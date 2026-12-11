import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Key/value settings with store overrides and a short in-memory cache.
 * Keys mirror the legacy `settings` table (shipping_charge, free_shipping_threshold,
 * tax_percent, low_stock_threshold, ...) so imported values keep working.
 */
@Injectable()
export class SettingsService {
  private cache = new Map<string, { v: string | null; at: number }>();
  private readonly ttlMs = 30_000;

  constructor(private readonly prisma: PrismaService) {}

  async get(key: string, fallback: string | null = null, storeId: number | null = null): Promise<string | null> {
    const ck = `${storeId ?? 'g'}:${key}`;
    const hit = this.cache.get(ck);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.v ?? fallback;
    let row = storeId ? await this.prisma.setting.findFirst({ where: { storeId, key } }) : null;
    if (!row) row = await this.prisma.setting.findFirst({ where: { storeId: null, key } });
    const v = row?.value ?? null;
    this.cache.set(ck, { v, at: Date.now() });
    return v ?? fallback;
  }

  async num(key: string, fallback = 0, storeId: number | null = null): Promise<number> {
    const raw = await this.get(key, null, storeId);
    const n = raw === null || raw.trim() === '' ? NaN : Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  async bool(key: string, fallback = false, storeId: number | null = null): Promise<boolean> {
    const v = await this.get(key, null, storeId);
    return v === null ? fallback : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
  }

  async set(key: string, value: string | null, storeId: number | null = null): Promise<void> {
    const existing = await this.prisma.setting.findFirst({ where: { storeId, key } });
    if (existing) await this.prisma.setting.update({ where: { id: existing.id }, data: { value } });
    else await this.prisma.setting.create({ data: { storeId, key, value } });
    this.cache.delete(`${storeId ?? 'g'}:${key}`);
  }

  async all(storeId: number | null = null): Promise<Record<string, string | null>> {
    const rows = await this.prisma.setting.findMany({ where: { storeId } });
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
}

@Global()
@Module({ providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
