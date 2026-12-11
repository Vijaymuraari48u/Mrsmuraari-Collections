import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { DomainEvents } from '../../common/events';
import { JobsService } from '../../common/infra/jobs.service';
import { OrderLifecycleService } from '../orders/order-lifecycle.service';
import { IThinkAdapter, normaliseStatus, Parcel, RateQuote, ShippingProviderAdapter, ShiprocketAdapter, TrackingEventDto } from './providers';
import { sha256 } from '../../common/crypto';
import { D } from '../../common/money';
import { env } from '../../config/env';

@Injectable()
export class ShippingService implements OnModuleInit {
  private readonly log = new Logger('Shipping');
  private readonly adapters: Record<string, ShippingProviderAdapter>;

  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly events: DomainEvents,
    private readonly jobs: JobsService, private readonly lifecycle: OrderLifecycleService, shiprocket: ShiprocketAdapter, ithink: IThinkAdapter) {
    this.adapters = { shiprocket, ithink };
  }

  onModuleInit(): void {
    this.jobs.register('shipping.sync-active', () => this.syncActive());
    void this.jobs.repeat('shipping.sync-active', 2 * 3600_000);
  }

  private adapter(code: string): ShippingProviderAdapter {
    const a = this.adapters[code];
    if (!a) throw new BadRequestException(`Unknown shipping provider ${code}`);
    if (!a.configured()) throw new BadRequestException(`${code} credentials are not configured.`);
    return a;
  }

  async providers() {
    const rows = await this.prisma.shippingProvider.findMany({ orderBy: { priority: 'asc' } });
    return Object.keys(this.adapters).map((code) => {
      const row = rows.find((r) => r.code === code);
      return { code, name: row?.name ?? code, isActive: row?.isActive ?? true, isDefault: row?.isDefault ?? code === 'shiprocket', configured: this.adapters[code].configured(), settings: row?.settings ?? {} };
    });
  }

  // ─────────── PIN codes & checkout serviceability ───────────

  async pincodeLookup(pin: string) {
    if (!/^[1-9]\d{5}$/.test(pin)) throw new BadRequestException('Enter a valid 6-digit Indian PIN code.');
    const rows = await this.prisma.pinCode.findMany({ where: { pincode: pin }, orderBy: { officeName: 'asc' }, take: 50 });
    if (!rows.length) return { found: false, pincode: pin, message: `PIN code ${pin} was not found in our postal directory. Please check the PIN or enter city and state manually.` };
    return { found: true, pincode: pin, state: rows[0].state, district: rows[0].district, city: rows[0].district,
      offices: rows.map((r) => ({ name: r.officeName, type: r.officeType, delivery: r.delivery })) };
  }

  private async parcelFor(orderId: number | null, deliveryPincode: string, cod: boolean, declared: number): Promise<Parcel> {
    let weight = 0;
    if (orderId) {
      const items = await this.prisma.orderItem.findMany({ where: { orderId }, select: { quantity: true, productId: true } });
      const prods = await this.prisma.product.findMany({ where: { id: { in: items.map((i) => i.productId!).filter(Boolean) } }, select: { id: true, weightKg: true } });
      weight = items.reduce((s, i) => s + i.quantity * D(prods.find((p) => p.id === i.productId)?.weightKg ?? 0.5).toNumber(), 0);
    }
    return { pickupPincode: env.shiprocket.pickupPincode || (await this.settings.get('pickup_pincode', '')) || '', deliveryPincode, cod, declaredValue: declared,
      weightKg: Math.max(0.5, Math.round(weight * 100) / 100 || 0.5), lengthCm: 30, widthCm: 25, heightCm: 5 };
  }

  /** Checkout delivery estimate; uses whichever provider is configured, never blocks checkout on API errors. */
  async serviceability(pin: string, cod: boolean, value = 1000) {
    if (!/^[1-9]\d{5}$/.test(pin)) throw new BadRequestException('Enter a valid 6-digit Indian PIN code.');
    const parcel = await this.parcelFor(null, pin, cod, value);
    if (!parcel.pickupPincode) return { checked: false, serviceable: true, message: 'Delivery available across India.' };
    for (const p of await this.providers()) {
      if (!p.isActive || !p.configured) continue;
      try {
        const quotes = (await this.adapters[p.code].rates(parcel)).filter((q) => !cod || q.cod);
        if (!quotes.length) return { checked: true, serviceable: false, message: cod ? 'Cash on delivery is not available for this PIN code.' : 'Sorry, we do not deliver to this PIN code yet.' };
        const fastest = quotes.reduce((m, q) => (q.etaDays !== null && (m.etaDays === null || q.etaDays < m.etaDays) ? q : m), quotes[0]);
        return { checked: true, serviceable: true, etaDays: fastest.etaDays, codAvailable: quotes.some((q) => q.cod), message: fastest.etaDays ? `Delivery in about ${fastest.etaDays} days.` : 'Delivery available.' };
      } catch (e) { this.log.warn(`serviceability via ${p.code} failed: ${(e as Error).message}`); }
    }
    return { checked: false, serviceable: true, message: 'Delivery available across India.' };
  }

  // ─────────── Admin: rate comparison, booking, tracking ───────────

  async compareRates(orderId: number): Promise<RateQuote[]> {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const parcel = await this.parcelFor(orderId, order.shippingPincode ?? '', order.paymentMethod === 'cod' && order.paymentStatus !== 'PAID', D(order.totalAmount).toNumber());
    const all: RateQuote[] = [];
    for (const p of await this.providers()) {
      if (!p.isActive || !p.configured) continue;
      try { all.push(...(await this.adapters[p.code].rates(parcel)).filter((q) => !parcel.cod || q.cod)); }
      catch (e) { this.log.warn(`rates via ${p.code} failed: ${(e as Error).message}`); }
    }
    return all.sort((a, b) => a.total - b.total);
  }

  async book(orderId: number, providerCode: string, courierId: string | undefined, adminId: number, orderGroupId?: number) {
    if ((providerCode === 'shiprocket' || providerCode === 'ithink') && !env.shippingBookingAllowed(providerCode)) {
      throw new BadRequestException(`Courier booking is switched off on this ${env.appEnv} server, so no real pickup is created. Rates and tracking still work. Set SHIPPING_LIVE_BOOKINGS=true only if you really want to book with this account.`);
    }
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, user: true } });
    if (!['CONFIRMED', 'PROCESSING', 'PACKED'].includes(order.status)) throw new BadRequestException(`Orders in ${order.status} status cannot be shipped.`);
    const active = await this.prisma.shipment.findFirst({ where: { orderId, isCancelled: false, ...(orderGroupId ? { orderGroupId } : {}) } });
    if (active) throw new BadRequestException(`A shipment already exists (AWB ${active.awbNumber ?? 'pending'}). Cancel it first to rebook.`);
    const idempotencyKey = sha256(`${orderId}:${orderGroupId ?? 0}:${providerCode}:${Date.now() - (Date.now() % 60_000)}`);
    const s = order.shipping as Record<string, string>;
    const cod = order.paymentMethod === 'cod' && order.paymentStatus !== 'PAID';
    const items = orderGroupId ? order.items.filter((i) => i.orderGroupId === orderGroupId) : order.items;
    const prods = await this.prisma.product.findMany({ where: { id: { in: items.map((i) => i.productId!).filter(Boolean) } }, select: { id: true, hsnCode: true } });
    const parcel = await this.parcelFor(orderId, s.pincode, cod, D(order.totalAmount).toNumber());
    const result = await this.adapter(providerCode).book({
      orderNumber: orderGroupId ? `${order.orderNumber}-${orderGroupId}` : order.orderNumber, orderDate: order.createdAt, paymentMode: cod ? 'COD' : 'Prepaid',
      total: D(order.totalAmount).toNumber(), courierId, parcel,
      customer: { name: s.name, phone: s.phone, email: order.user?.email ?? order.guestEmail ?? '', address: s.addressLine, address2: [s.addressLine2, s.landmark].filter(Boolean).join(', '),
        city: s.city, state: s.state, pincode: s.pincode, country: s.country || 'India' },
      items: items.map((i) => ({ name: i.productName, sku: i.sku ?? `ITEM-${i.id}`, units: i.quantity, price: D(i.unitPrice).toNumber(), hsn: prods.find((p) => p.id === i.productId)?.hsnCode })),
    });
    const shipment = await this.prisma.shipment.create({ data: { orderId, orderGroupId: orderGroupId ?? null, providerCode, providerOrderId: result.providerOrderId,
      providerShipmentId: result.providerShipmentId, awbNumber: result.awb, courierName: result.courierName, courierCompanyId: result.courierId,
      paymentMode: cod ? 'COD' : 'Prepaid', weightKg: parcel.weightKg, labelUrl: result.labelUrl, trackingUrl: result.trackingUrl, status: result.awb ? 'AWB_ASSIGNED' : 'CREATED',
      idempotencyKey, raw: result.raw as any } });
    await this.prisma.orderHistory.create({ data: { orderId, status: 'shipment_booked', notes: `${providerCode} · ${result.courierName ?? ''} · AWB ${result.awb ?? 'pending'}`, actor: `admin:${adminId}` } });
    if (result.awb && !orderGroupId) await this.lifecycle.updateStatus(orderId, OrderStatus.SHIPPED, `admin:${adminId}`, undefined, { trackingNumber: result.awb, courier: result.courierName }).catch(() => undefined);
    return shipment;
  }

  private ithink(): IThinkAdapter {
    const a = this.adapter('ithink');
    return a as IThinkAdapter;
  }
  private assertBookingAllowed(provider: 'shiprocket' | 'ithink', what: string) {
    if (!env.shippingBookingAllowed(provider)) {
      throw new BadRequestException(`${what} is switched off on this ${env.appEnv} server, so nothing real is sent to the courier. Set SHIPPING_LIVE_BOOKINGS=true only if you really want to use this account.`);
    }
  }

  /** Pickup manifest PDF for a booked iThink shipment. Creates nothing at the courier. */
  async manifest(shipmentId: number): Promise<{ manifestUrl: string }> {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (s.providerCode !== 'ithink') throw new BadRequestException('Manifests are available for iThink shipments only.');
    if (!s.awbNumber || s.isCancelled) throw new BadRequestException('This shipment has no active AWB.');
    const url = await this.ithink().manifest([s.awbNumber]);
    if (!url) throw new BadRequestException('iThink did not return a manifest.');
    await this.prisma.shipment.update({ where: { id: shipmentId }, data: { manifestUrl: url } });
    return { manifestUrl: url };
  }

  /** Ask iThink to try delivery again after a failed attempt (NDR). */
  async ndrReattempt(shipmentId: number, remarks: string): Promise<{ message: string }> {
    this.assertBookingAllowed('ithink', 'Asking the courier to re-attempt delivery');
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (s.providerCode !== 'ithink') throw new BadRequestException('Re-attempt requests are available for iThink shipments only.');
    if (!s.awbNumber || s.isCancelled) throw new BadRequestException('This shipment has no active AWB.');
    if (s.status !== 'NDR') throw new BadRequestException(`Only failed deliveries (NDR) can be re-attempted; this shipment is ${s.status}.`);
    const message = await this.ithink().ndrReattempt(s.awbNumber, remarks);
    await this.prisma.orderHistory.create({ data: { orderId: s.orderId, status: 'ndr_reattempt', notes: `Re-attempt requested for AWB ${s.awbNumber}${remarks ? `: ${remarks}` : ''}` } });
    return { message };
  }

  /** Book iThink to collect an approved return from the customer. Stored on the return request, not as a shipment. */
  async bookReturnPickup(returnId: number, adminId: number) {
    this.assertBookingAllowed('ithink', 'Booking a return pickup');
    const ret = await this.prisma.returnRequest.findUniqueOrThrow({ where: { id: returnId }, include: { order: { include: { items: true } } } });
    if (ret.status !== 'approved') throw new BadRequestException('Approve the return before booking a pickup.');
    if (ret.pickupAwb || ret.pickupRef) throw new BadRequestException(`A pickup is already booked (${ret.pickupAwb ?? ret.pickupRef}).`);
    const o = ret.order; const s = o.shipping as Record<string, string>;
    const items = ret.orderItemId ? o.items.filter((i) => i.id === ret.orderItemId) : o.items;
    const parcel = await this.parcelFor(o.id, s.pincode, false, D(o.totalAmount).toNumber());
    const total = items.reduce((n, i) => n + D(i.unitPrice).toNumber() * i.quantity, 0);
    const r = await this.ithink().reversePickup({ reference: `REV-${o.orderNumber}-${ret.id}`, total,
      parcel: { weightKg: parcel.weightKg, lengthCm: parcel.lengthCm, widthCm: parcel.widthCm, heightCm: parcel.heightCm },
      customer: { name: s.name, phone: s.phone, address: [s.addressLine, s.addressLine2, s.landmark].filter(Boolean).join(', '), city: s.city, state: s.state, pincode: s.pincode },
      items: items.map((i) => ({ name: i.productName, sku: i.sku ?? `ITEM-${i.id}`, units: i.quantity, price: D(i.unitPrice).toNumber() })) });
    const saved = await this.prisma.returnRequest.update({ where: { id: returnId }, data: { pickupProvider: 'ithink', pickupRef: r.providerRef, pickupAwb: r.awb ?? null,
      pickupStatus: r.awb ? 'PICKUP_SCHEDULED' : 'REQUESTED', pickupBookedAt: new Date() } });
    await this.prisma.orderHistory.create({ data: { orderId: o.id, status: 'return_pickup_booked', notes: `iThink return pickup ${r.awb ? `AWB ${r.awb}` : r.providerRef}`, actor: `admin:${adminId}` } });
    return saved;
  }

  /** Latest courier status of a return pickup. */
  async trackReturnPickup(returnId: number) {
    const ret = await this.prisma.returnRequest.findUniqueOrThrow({ where: { id: returnId } });
    if (!ret.pickupAwb || ret.pickupProvider !== 'ithink') throw new BadRequestException('This return has no courier AWB to track yet.');
    const events = await this.ithink().track(ret.pickupAwb);
    const last = events[events.length - 1];
    const saved = last ? await this.prisma.returnRequest.update({ where: { id: returnId }, data: { pickupStatus: last.rawStatus.slice(0, 80) } }) : ret;
    return { ...saved, events };
  }

  async cancelShipment(shipmentId: number, reason: string) {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (s.isCancelled) return s;
    if (this.adapters[s.providerCode]) await this.adapter(s.providerCode).cancel({ awb: s.awbNumber, providerOrderId: s.providerOrderId });
    const updated = await this.prisma.shipment.update({ where: { id: shipmentId }, data: { isCancelled: true, cancelReason: reason, status: 'CANCELLED' } });
    // Booking moved the order to SHIPPED. If the parcel never left (no other live shipment, not yet out for delivery or delivered),
    // put the order back to CONFIRMED so it shows in "Ready to ship" and can be rebooked with another courier.
    const order = await this.prisma.order.findUnique({ where: { id: s.orderId }, select: { status: true } });
    const others = await this.prisma.shipment.count({ where: { orderId: s.orderId, isCancelled: false } });
    if (order?.status === OrderStatus.SHIPPED && others === 0) {
      await this.prisma.order.update({ where: { id: s.orderId }, data: { status: OrderStatus.CONFIRMED } });
      await this.prisma.orderGroup.updateMany({ where: { orderId: s.orderId, status: OrderStatus.SHIPPED }, data: { status: OrderStatus.CONFIRMED } });
      await this.prisma.orderHistory.create({ data: { orderId: s.orderId, status: 'confirmed', notes: `Shipment ${s.awbNumber ?? s.id} cancelled: ${reason}. Order is ready to ship again.`, actor: 'system' } });
    }
    return updated;
  }

  async syncShipment(shipmentId: number): Promise<number> {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (!s.awbNumber || s.isCancelled || !this.adapters[s.providerCode]) return 0;
    const events = await this.adapter(s.providerCode).track(s.awbNumber);
    const n = await this.recordEvents(s.id, s.orderId, s.providerCode, s.awbNumber, events);
    await this.prisma.shipment.update({ where: { id: s.id }, data: { lastSyncAt: new Date() } });
    return n;
  }

  /** Stores new tracking events (deduplicated by hash) and advances the order when the courier status warrants it. */
  async recordEvents(shipmentId: number | null, orderId: number, provider: string, awb: string | null, events: TrackingEventDto[]): Promise<number> {
    let added = 0;
    for (const e of events) {
      const eventHash = sha256(`${provider}|${awb}|${e.rawStatus}|${e.time?.toISOString() ?? ''}|${e.location ?? ''}`);
      try {
        await this.prisma.trackingEvent.create({ data: { shipmentId, orderId, providerCode: provider, awbNumber: awb, eventHash, normalizedStatus: e.status,
          rawStatus: e.rawStatus.slice(0, 150), location: e.location?.slice(0, 150), remarks: e.remarks, eventTime: e.time ?? new Date() } });
        added++;
      } catch { /* duplicate */ }
    }
    if (!added) return 0;
    const latest = [...events].sort((a, b) => (b.time?.getTime() ?? 0) - (a.time?.getTime() ?? 0))[0];
    if (shipmentId) await this.prisma.shipment.update({ where: { id: shipmentId }, data: { status: latest.status } });
    const map: Record<string, OrderStatus | undefined> = { IN_TRANSIT: OrderStatus.SHIPPED, OUT_FOR_DELIVERY: OrderStatus.OUT_FOR_DELIVERY, DELIVERED: OrderStatus.DELIVERED, RTO_DELIVERED: OrderStatus.RETURNED };
    const target = map[latest.status];
    if (target) await this.lifecycle.updateStatus(orderId, target, `courier:${provider}`, latest.rawStatus).catch(() => undefined);
    this.events.emit('shipment.update', { orderId, status: latest.status, awb });
    return added;
  }

  async syncActive(): Promise<number> {
    const active = await this.prisma.shipment.findMany({ where: { isCancelled: false, awbNumber: { not: null }, status: { notIn: ['DELIVERED', 'RTO_DELIVERED', 'CANCELLED'] },
      providerCode: { in: Object.keys(this.adapters) } }, select: { id: true }, take: 300 });
    let n = 0;
    for (const s of active) n += await this.syncShipment(s.id).catch(() => 0);
    return n;
  }

  /** Courier push webhooks (Shiprocket / iThink). Matched by AWB. */
  async handleWebhook(provider: 'shiprocket' | 'ithink', body: any) {
    const awb = String(body?.awb ?? body?.awb_number ?? body?.waybill ?? '').trim();
    if (!awb) return { ok: true, ignored: 'no awb' };
    // Newest live shipment first: couriers can re-issue an AWB that belonged to a cancelled booking.
    const s = await this.prisma.shipment.findFirst({ where: { awbNumber: awb }, orderBy: [{ isCancelled: 'asc' }, { createdAt: 'desc' }] });
    if (!s) return { ok: true, ignored: 'unknown awb' };
    const raw = String(body?.current_status ?? body?.shipment_status ?? body?.status ?? 'Update');
    const scans: TrackingEventDto[] = Array.isArray(body?.scans) && body.scans.length
      ? body.scans.map((x: any) => ({ status: normaliseStatus(x['sr-status-label'] ?? x.activity ?? ''), rawStatus: x.activity ?? x.status ?? raw, location: x.location, time: x.date ? new Date(x.date) : undefined }))
      : [{ status: normaliseStatus(raw), rawStatus: raw, location: body?.current_location ?? body?.location, time: body?.current_timestamp || body?.status_date_time ? new Date(body.current_timestamp ?? body.status_date_time) : new Date() }];
    await this.recordEvents(s.id, s.orderId, provider, awb, scans);
    return { ok: true };
  }

  async ensureNotFound(orderId: number) {
    const o = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!o) throw new NotFoundException();
    return o;
  }
}
