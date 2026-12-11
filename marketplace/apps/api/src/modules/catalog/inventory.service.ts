import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';

type Tx = Prisma.TransactionClient;

/**
 * Inventory with race-safe decrements: every decrement is a conditional
 * UPDATE (quantity >= requested), so two concurrent checkouts can never
 * push stock below zero.
 */
@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async available(offerId: number, tx: Tx = this.prisma): Promise<number> {
    const rows = await tx.inventory.findMany({ where: { offerId }, select: { quantity: true, reserved: true } });
    return rows.reduce((s, r) => s + Math.max(0, r.quantity - r.reserved), 0);
  }

  async availableMany(offerIds: number[], tx: Tx = this.prisma): Promise<Map<number, number>> {
    const rows = await tx.inventory.findMany({ where: { offerId: { in: offerIds } }, select: { offerId: true, quantity: true, reserved: true } });
    const m = new Map<number, number>(offerIds.map((id) => [id, 0]));
    for (const r of rows) m.set(r.offerId, (m.get(r.offerId) ?? 0) + Math.max(0, r.quantity - r.reserved));
    return m;
  }

  /** Decrement across warehouses (largest stock first). Throws if insufficient. */
  async decrement(tx: Tx, offerId: number, qty: number, reference: string): Promise<void> {
    let remaining = qty;
    const rows = await tx.inventory.findMany({ where: { offerId, quantity: { gt: 0 } }, orderBy: { quantity: 'desc' } });
    for (const row of rows) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, row.quantity - row.reserved);
      if (take <= 0) continue;
      const res = await tx.inventory.updateMany({ where: { id: row.id, quantity: { gte: take + row.reserved } }, data: { quantity: { decrement: take } } });
      if (res.count === 1) {
        await tx.inventoryMovement.create({ data: { inventoryId: row.id, delta: -take, reason: 'order', reference } });
        remaining -= take;
      }
    }
    if (remaining > 0) throw new BadRequestException('Some items just went out of stock. Please review your cart.');
  }

  async increment(tx: Tx, offerId: number, qty: number, reason: string, reference: string, warehouseId?: number): Promise<void> {
    const inv = warehouseId
      ? await tx.inventory.upsert({ where: { offerId_warehouseId: { offerId, warehouseId } }, create: { offerId, warehouseId, quantity: 0 }, update: {} })
      : (await tx.inventory.findFirst({ where: { offerId }, orderBy: { quantity: 'desc' } })) ?? (await this.ensureDefault(tx, offerId));
    await tx.inventory.update({ where: { id: inv.id }, data: { quantity: { increment: qty } } });
    await tx.inventoryMovement.create({ data: { inventoryId: inv.id, delta: qty, reason, reference } });
  }

  /** Absolute set (admin/vendor stock edits, supplier sync). */
  async setQuantity(tx: Tx, offerId: number, quantity: number, reason: string, warehouseId?: number): Promise<number> {
    const inv = warehouseId
      ? await tx.inventory.upsert({ where: { offerId_warehouseId: { offerId, warehouseId } }, create: { offerId, warehouseId, quantity: 0 }, update: {} })
      : (await tx.inventory.findFirst({ where: { offerId } })) ?? (await this.ensureDefault(tx, offerId));
    const delta = Math.max(0, quantity) - inv.quantity;
    if (delta !== 0) {
      await tx.inventory.update({ where: { id: inv.id }, data: { quantity: Math.max(0, quantity) } });
      await tx.inventoryMovement.create({ data: { inventoryId: inv.id, delta, reason } });
    }
    return delta;
  }

  private async ensureDefault(tx: Tx, offerId: number) {
    const offer = await tx.offer.findUniqueOrThrow({ where: { id: offerId } });
    const code = offer.vendorId ? `V${offer.vendorId}-MAIN` : offer.supplierId ? `S${offer.supplierId}-DROP` : 'MM-MAIN';
    const wh = await tx.warehouse.upsert({
      where: { code }, update: {},
      create: { code, name: offer.vendorId ? 'Vendor warehouse' : offer.supplierId ? 'Supplier (dropship)' : 'MrsMuraari main warehouse', vendorId: offer.vendorId },
    });
    return tx.inventory.upsert({ where: { offerId_warehouseId: { offerId, warehouseId: wh.id } }, create: { offerId, warehouseId: wh.id, quantity: 0 }, update: {} });
  }
}
