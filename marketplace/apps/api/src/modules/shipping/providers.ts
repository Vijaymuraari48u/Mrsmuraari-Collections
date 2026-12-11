import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { env } from '../../config/env';

export interface RateQuote {
  provider: string; courierId: string; courierName: string; freight: number; codCharges: number; total: number;
  etaDays: number | null; cod: boolean; raw?: unknown;
}
export interface Parcel { pickupPincode: string; deliveryPincode: string; weightKg: number; lengthCm: number; widthCm: number; heightCm: number; cod: boolean; declaredValue: number }
export interface BookingRequest {
  orderNumber: string; orderDate: Date; paymentMode: 'COD' | 'Prepaid'; total: number; courierId?: string; parcel: Parcel;
  customer: { name: string; phone: string; email: string; address: string; address2?: string | null; city: string; state: string; pincode: string; country: string };
  items: Array<{ name: string; sku: string; units: number; price: number; hsn?: string | null }>;
}
export interface BookingResult { providerOrderId?: string; providerShipmentId?: string; awb?: string; courierName?: string; courierId?: string; labelUrl?: string; trackingUrl?: string; raw: unknown }
export interface TrackingEventDto { status: string; rawStatus: string; location?: string; remarks?: string; time?: Date }
/** A customer return collected from the customer's address (reverse pickup). */
export interface ReversePickupRequest {
  reference: string; total: number; parcel: Omit<Parcel, 'cod' | 'declaredValue' | 'deliveryPincode' | 'pickupPincode'>;
  customer: { name: string; phone: string; address: string; city: string; state: string; pincode: string };
  items: Array<{ name: string; sku: string; units: number; price: number }>;
}
export interface ReversePickupResult { providerRef: string; awb?: string; courierName?: string; raw: unknown }

/** Indian mobile number as couriers expect it: the last 10 digits. */
/** "YYYY-MM-DD HH:mm:ss" in India time, the order_date format the old site sent to iThink. */
export const istDateTime = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 19).replace("T", " ");
export const mobile10 = (phone: string) => String(phone ?? '').replace(/\D/g, '').slice(-10);

export interface ShippingProviderAdapter {
  code: string;
  configured(): boolean;
  rates(p: Parcel): Promise<RateQuote[]>;
  book(r: BookingRequest): Promise<BookingResult>;
  track(awb: string): Promise<TrackingEventDto[]>;
  cancel(ref: { awb?: string | null; providerOrderId?: string | null }): Promise<void>;
}

/** Normalises courier status text to our shipment / order vocabulary. */
export function normaliseStatus(raw: string): string {
  const s = raw.toUpperCase();
  if (/RTO.*DELIVER/.test(s)) return 'RTO_DELIVERED';
  if (/RTO/.test(s)) return 'RTO';
  if (/UNDELIVER|NDR|FAILED ATTEMPT|NOT DELIVERED/.test(s)) return 'NDR';
  if (/OUT FOR DELIVERY|OFD/.test(s)) return 'OUT_FOR_DELIVERY';
  if (/DELIVERED/.test(s)) return 'DELIVERED';
  if (/CANCEL/.test(s)) return 'CANCELLED';
  if (/PICKED|IN TRANSIT|SHIPPED|DISPATCH|REACHED|MANIFEST/.test(s)) return 'IN_TRANSIT';
  if (/PICKUP/.test(s)) return 'PICKUP_SCHEDULED';
  return 'UPDATE';
}

/** A courier API reply that was not 2xx; `status` lets callers react to 401 (expired or revoked token). */
export class CourierHttpError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

abstract class HttpAdapter {
  protected readonly log: Logger;
  constructor(protected readonly prisma: PrismaService, public readonly code: string) { this.log = new Logger(`Ship:${code}`); }

  protected async http<T>(op: string, url: string, init: RequestInit & { json?: unknown }, mask: (s: string) => string = (s) => s, maskResponse: (s: string) => string = (s) => s): Promise<T> {
    const started = Date.now();
    const body = init.json !== undefined ? JSON.stringify(init.json) : (init.body as string | undefined);
    let status = 0; let text = '';
    try {
      const res = await fetch(url, { ...init, body, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(25_000) });
      status = res.status; text = await res.text();
      if (!res.ok) throw new CourierHttpError(`${this.code} ${op} failed (${status}): ${maskResponse(text).slice(0, 300)}`, status);
      return (text ? JSON.parse(text) : {}) as T;
    } finally {
      await this.prisma.shippingApiLog.create({ data: { providerCode: this.code, operation: op, endpoint: url.split('?')[0], requestBody: body ? mask(body).slice(0, 20000) : null,
        status, responseBody: maskResponse(text).slice(0, 20000), durationMs: Date.now() - started, isSuccess: status >= 200 && status < 300 } }).catch(() => undefined);
    }
  }
}

@Injectable()
export class ShiprocketAdapter extends HttpAdapter implements ShippingProviderAdapter {
  private token: { value: string; at: number } | null = null;
  private loggingIn: Promise<string> | null = null;
  /** Shiprocket tokens last 10 days; renew after 8 so a token never expires mid-request. */
  static readonly TOKEN_TTL_MS = 8 * 86400_000;
  private get base() { return env.shiprocket.apiBase; }
  constructor(prisma: PrismaService) { super(prisma, 'shiprocket'); }

  configured(): boolean { return !!(env.shiprocket.email && env.shiprocket.password); }

  /** Logs in at most once at a time; concurrent callers share the same login. The password and the token are masked in the API log. */
  private async login(): Promise<string> {
    if (!this.loggingIn) {
      this.loggingIn = this.http<{ token?: string }>('auth', `${this.base}/auth/login`, { method: 'POST', json: { email: env.shiprocket.email, password: env.shiprocket.password } },
        (s) => s.replace(/"password":"[^"]*"/, '"password":"***"'), (s) => s.replace(/"token":"[^"]*"/, '"token":"***"'))
        .then((r) => {
          if (!r.token) throw new CourierHttpError('shiprocket auth failed: no token in the login reply', 502);
          this.token = { value: r.token, at: Date.now() };
          return r.token;
        })
        .finally(() => { this.loggingIn = null; });
    }
    return this.loggingIn;
  }

  private async auth(): Promise<Record<string, string>> {
    const value = this.token && Date.now() - this.token.at < ShiprocketAdapter.TOKEN_TTL_MS ? this.token.value : await this.login();
    return { Authorization: `Bearer ${value}` };
  }

  /** Runs one authorised call; if Shiprocket answers 401 (token revoked early, e.g. after a password change) it logs in again and retries once.
   *  A 401 means Shiprocket rejected the request before acting on it, so the retry cannot create anything twice. */
  private async authed<T>(fn: (h: Record<string, string>) => Promise<T>): Promise<T> {
    try { return await fn(await this.auth()); } catch (e) {
      if (!(e instanceof CourierHttpError) || e.status !== 401) throw e;
      this.token = null;
      return fn(await this.auth());
    }
  }

  async rates(p: Parcel): Promise<RateQuote[]> {
    const qs = new URLSearchParams({ pickup_postcode: p.pickupPincode, delivery_postcode: p.deliveryPincode, cod: p.cod ? '1' : '0', weight: String(p.weightKg),
      length: String(p.lengthCm), breadth: String(p.widthCm), height: String(p.heightCm), declared_value: String(p.declaredValue) });
    const r = await this.authed((h) => this.http<any>('serviceability', `${this.base}/courier/serviceability/?${qs}`, { method: 'GET', headers: h }));
    return (r?.data?.available_courier_companies ?? []).map((c: any) => ({
      provider: this.code, courierId: String(c.courier_company_id), courierName: c.courier_name, freight: Number(c.freight_charge ?? c.rate ?? 0),
      codCharges: Number(c.cod_charges ?? 0), total: Number(c.rate ?? 0), etaDays: c.estimated_delivery_days ? Number(c.estimated_delivery_days) : null, cod: c.cod === 1, raw: c,
    }));
  }

  async book(r: BookingRequest): Promise<BookingResult> {
    const created = await this.authed((h) => this.http<any>('create_order', `${this.base}/orders/create/adhoc`, { method: 'POST', headers: h, json: {
      order_id: r.orderNumber, order_date: r.orderDate.toISOString().slice(0, 16).replace('T', ' '), pickup_location: env.shiprocket.pickupLocation,
      billing_customer_name: r.customer.name, billing_last_name: '', billing_address: r.customer.address, billing_address_2: r.customer.address2 ?? '',
      billing_city: r.customer.city, billing_pincode: r.customer.pincode, billing_state: r.customer.state, billing_country: r.customer.country,
      billing_email: r.customer.email, billing_phone: r.customer.phone, shipping_is_billing: true,
      order_items: r.items.map((i) => ({ name: i.name, sku: i.sku, units: i.units, selling_price: i.price, hsn: i.hsn ?? '' })),
      payment_method: r.paymentMode, sub_total: r.total, length: r.parcel.lengthCm, breadth: r.parcel.widthCm, height: r.parcel.heightCm, weight: r.parcel.weightKg,
    } }));
    const h = await this.auth();
    const shipmentId = String(created.shipment_id ?? '');
    let awb: any = null;
    if (shipmentId) {
      awb = await this.http<any>('assign_awb', `${this.base}/courier/assign/awb`, { method: 'POST', headers: h, json: { shipment_id: shipmentId, ...(r.courierId ? { courier_id: r.courierId } : {}) } });
      await this.http('pickup', `${this.base}/courier/generate/pickup`, { method: 'POST', headers: h, json: { shipment_id: [shipmentId] } }).catch((e) => this.log.warn(String(e)));
    }
    const label = shipmentId ? await this.http<any>('label', `${this.base}/courier/generate/label`, { method: 'POST', headers: h, json: { shipment_id: [shipmentId] } }).catch(() => null) : null;
    const d = awb?.response?.data ?? {};
    return { providerOrderId: String(created.order_id ?? ''), providerShipmentId: shipmentId, awb: d.awb_code, courierName: d.courier_name, courierId: d.courier_company_id ? String(d.courier_company_id) : undefined,
      labelUrl: label?.label_url, trackingUrl: d.awb_code ? `https://shiprocket.co/tracking/${d.awb_code}` : undefined, raw: { created, awb, label } };
  }

  async track(awb: string): Promise<TrackingEventDto[]> {
    const r = await this.authed((h) => this.http<any>('track', `${this.base}/courier/track/awb/${encodeURIComponent(awb)}`, { method: 'GET', headers: h }));
    const acts = r?.tracking_data?.shipment_track_activities ?? [];
    return acts.map((a: any) => ({ status: normaliseStatus(a['sr-status-label'] ?? a.activity ?? ''), rawStatus: a.activity ?? a['sr-status-label'] ?? 'Update', location: a.location, time: a.date ? new Date(a.date) : undefined }));
  }

  async cancel(ref: { awb?: string | null; providerOrderId?: string | null }): Promise<void> {
    await this.authed(async (h) => {
    if (ref.providerOrderId) await this.http('cancel', `${this.base}/orders/cancel`, { method: 'POST', headers: h, json: { ids: [Number(ref.providerOrderId)] } });
    else if (ref.awb) await this.http('cancel_awb', `${this.base}/orders/cancel/shipment/awbs`, { method: 'POST', headers: h, json: { awbs: [ref.awb] } });
    });
  }
}

@Injectable()
export class IThinkAdapter extends HttpAdapter implements ShippingProviderAdapter {
  private get base() { return env.ithink.apiBase; }
  constructor(prisma: PrismaService) { super(prisma, 'ithink'); }

  configured(): boolean { return !!(env.ithink.accessToken && env.ithink.secretKey); }
  private mask = (s: string) => s.replace(/"(access_token|secret_key)":"[^"]*"/g, '"$1":"***"');

  /**
   * Every iThink API v3 call: POST {data: {access_token, secret_key, ...fields}}. iThink often answers HTTP 200 with
   * {"status":"error"}, so that is treated as a failure too. Credentials are masked in the courier log.
   */
  private async post<T = any>(op: string, endpoint: string, fields: Record<string, unknown>): Promise<T> {
    const r = await this.http<any>(op, `${this.base}/${endpoint}`, { method: 'POST', json: { data: { access_token: env.ithink.accessToken, secret_key: env.ithink.secretKey, ...fields } } }, this.mask);
    if (String(r?.status ?? '').toLowerCase() === 'error') throw new CourierHttpError(`ithink ${op} failed: ${r.message ?? r.html_message ?? 'error'}`, 422);
    return r as T;
  }

  /** Registered pickup / return warehouses. Read-only: used by the connection check. */
  async warehouses(): Promise<Array<{ id: string; name: string; pincode: string }>> {
    const r = await this.post('warehouses', 'warehouse/get.json', {});
    return (Array.isArray(r?.data) ? r.data : Object.values(r?.data ?? {})).map((w: any) => ({
      id: String(w.id ?? w.warehouse_id ?? ''), name: String(w.company_name ?? w.name ?? w.warehouse_name ?? ''), pincode: String(w.pincode ?? w.pin ?? '') }));
  }

  /** Whether iThink delivers to a PIN code (read-only). */
  async pincode(pin: string): Promise<{ serviceable: boolean; couriers: unknown }> {
    const r = await this.post('pincode', 'pincode/check.json', { pincode: pin });
    const data = r?.data ?? {};
    return { serviceable: !!data && Object.keys(data).length > 0, couriers: data };
  }

  async rates(p: Parcel): Promise<RateQuote[]> {
    const r = await this.post('rate', 'rate/check.json', { from_pincode: p.pickupPincode, to_pincode: p.deliveryPincode,
      shipping_weight_kg: String(p.weightKg), order_type: 'forward', payment_method: p.cod ? 'cod' : 'prepaid', payment_mode: p.cod ? 'COD' : 'Prepaid', product_mrp: String(p.declaredValue),
      shipping_length_cms: String(p.lengthCm), shipping_width_cms: String(p.widthCm), shipping_height_cms: String(p.heightCm) });
    return (r?.data ?? []).map((c: any) => ({ provider: this.code, courierId: String(c.logistic_name ?? c.logistics_name), courierName: c.logistic_name ?? c.logistics_name,
      freight: Number(c.rate ?? 0), codCharges: Number(c.cod_charges ?? 0), total: Number(c.rate ?? 0) + Number(c.cod_charges ?? 0),
      etaDays: c.delivery_tat ? Number(c.delivery_tat) : null, cod: String(c.cod).toUpperCase() === 'Y', raw: c }));
  }

  async book(r: BookingRequest): Promise<BookingResult> {
    const res = await this.post('order_add', 'order/add.json', { shipments: [{
      waybill: '', order: r.orderNumber, sub_order: '', order_date: istDateTime(r.orderDate), total_amount: String(r.total),
      name: r.customer.name, add: r.customer.address, add2: r.customer.address2 ?? '', pin: r.customer.pincode, city: r.customer.city, state: r.customer.state,
      country: r.customer.country || 'India', phone: mobile10(r.customer.phone), alt_phone: '', email: r.customer.email, is_billing_same_as_shipping: 'yes',
      products: r.items.map((i) => ({ product_name: i.name, product_sku: i.sku, product_quantity: String(i.units), product_price: String(i.price), product_hsn_code: i.hsn ?? '', product_discount: '0' })),
      shipment_length: String(r.parcel.lengthCm), shipment_width: String(r.parcel.widthCm), shipment_height: String(r.parcel.heightCm), weight: String(r.parcel.weightKg),
      payment_mode: r.paymentMode === 'COD' ? 'COD' : 'Prepaid', cod_amount: r.paymentMode === 'COD' ? String(r.total) : '0',
      reseller_name: 'Mrs Muraari Collections', return_address_id: env.ithink.returnAddressId,
    }], pickup_address_id: env.ithink.pickupAddressId, logistics: r.courierId ?? '', s_type: '', order_type: 'forward' });
    const first = res?.data ? (Object.values(res.data)[0] as any) : null;
    if (!first || String(first.status).toLowerCase() !== 'success') throw new Error(first?.remark ?? first?.message ?? 'iThink booking failed');
    const awb = String(first.waybill ?? first.awb_number ?? '');
    if (!awb) throw new Error('iThink did not return an AWB number');
    // Shipping label (PDF link). A failure here must not undo a booked shipment; the label can be fetched again later.
    const label = await this.label([awb]).catch((e) => { this.log.warn(String(e)); return null; });
    return { awb, courierName: first.logistic_name, providerOrderId: first.refnum, labelUrl: label ?? undefined,
      trackingUrl: `https://www.ithinklogistics.com/track-order?awb=${encodeURIComponent(awb)}`, raw: { order: res } };
  }

  /** Label PDF link for one or more AWBs. */
  async label(awbs: string[]): Promise<string | null> {
    const r = await this.post('label', 'shipping/label.json', { awb_numbers: awbs.join(','), page_size: 'A4', display_cod_prepaid: '1', display_shipper_mobile: '1', display_shipper_address: '1' });
    return String(r?.file_name ?? r?.data?.file_name ?? r?.label_url ?? '') || null;
  }

  /** Pickup manifest PDF link for the courier's driver. */
  async manifest(awbs: string[]): Promise<string | null> {
    const r = await this.post('manifest', 'shipping/manifest.json', { awb_numbers: awbs.join(',') });
    return String(r?.file_name ?? r?.data?.file_name ?? r?.manifest_url ?? '') || null;
  }

  async track(awb: string): Promise<TrackingEventDto[]> {
    const r = await this.post('track', 'order/track.json', { awb_number_list: awb });
    const rec = r?.data?.[awb] ?? (r?.data && typeof r.data === 'object' ? Object.values(r.data)[0] : null) as any;
    return ((rec?.scan_details ?? rec?.tracking_history ?? []) as any[]).filter((s) => s && (s.status || s.scan_status || s.status_remark)).map((s: any) => ({
      status: normaliseStatus(s.status ?? s.scan_status ?? ''), rawStatus: s.status ?? s.scan_status ?? s.status_remark ?? 'Update',
      location: s.status_location ?? s.scan_location ?? s.location, remarks: s.status_remark ?? s.remark ?? s.remarks,
      time: s.status_date_time || s.scan_date_time ? new Date(s.status_date_time ?? s.scan_date_time) : undefined }));
  }

  async cancel(ref: { awb?: string | null }): Promise<void> {
    if (!ref.awb) return;
    await this.post('cancel', 'order/cancel.json', { awb_numbers: ref.awb });
  }

  /** Ask the courier to try delivery again after a failed attempt (NDR). */
  async ndrReattempt(awb: string, remarks = ''): Promise<string> {
    const r = await this.post('ndr_reattempt', 'ndr/reattempt.json', { awb_number: awb, action: 'reattempt', ...(remarks ? { remarks } : {}) });
    return String(r?.message ?? 'Re-attempt requested.');
  }

  /** Book a courier to collect a customer return (order_type "reverse"). */
  async reversePickup(r: ReversePickupRequest): Promise<ReversePickupResult> {
    const res = await this.post('reverse_pickup', 'order/add.json', { pickup_address_id: env.ithink.pickupAddressId, shipments: [{
      order: r.reference, order_date: istDateTime(new Date()), order_type: 'reverse', total_amount: String(r.total),
      name: r.customer.name, add: r.customer.address, pin: r.customer.pincode, city: r.customer.city, state: r.customer.state, country: 'India', phone: mobile10(r.customer.phone),
      products: r.items.map((i) => ({ product_name: i.name, product_sku: i.sku, product_quantity: String(i.units), product_price: String(i.price) })),
      shipment_length: String(r.parcel.lengthCm), shipment_width: String(r.parcel.widthCm), shipment_height: String(r.parcel.heightCm), weight: String(r.parcel.weightKg),
      payment_mode: 'Prepaid', return_address_id: env.ithink.returnAddressId,
    }] });
    const first = res?.data ? (Object.values(res.data)[0] as any) : null;
    if (first && String(first.status ?? '').toLowerCase() === 'error') throw new Error(first.remark ?? 'iThink rejected the return pickup');
    return { providerRef: String(first?.refnum ?? r.reference), awb: first?.waybill ? String(first.waybill) : undefined, courierName: first?.logistic_name, raw: res };
  }
}
