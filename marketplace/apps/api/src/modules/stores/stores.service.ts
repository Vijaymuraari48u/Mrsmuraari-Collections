import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { PrismaService } from '../../common/prisma.service';

@Injectable()
export class StoresService {
  private hostCache = new Map<string, { id: number | null; at: number }>();
  private defaultId: { id: number | null; at: number } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async resolve(host: string | undefined): Promise<number | null> {
    const h = (host ?? '').toLowerCase().split(':')[0].replace(/^www\./, '');
    const hit = this.hostCache.get(h);
    if (hit && Date.now() - hit.at < 60_000) return hit.id;
    const d = h ? await this.prisma.storeDomain.findFirst({ where: { OR: [{ hostname: h }, { hostname: `www.${h}` }] }, select: { storeId: true } }) : null;
    const id = d?.storeId ?? (await this.defaultStoreId());
    this.hostCache.set(h, { id, at: Date.now() });
    return id;
  }

  async defaultStoreId(): Promise<number | null> {
    if (this.defaultId && Date.now() - this.defaultId.at < 60_000) return this.defaultId.id;
    const s = await this.prisma.store.findFirst({ where: { isDefault: true }, select: { id: true } });
    this.defaultId = { id: s?.id ?? null, at: Date.now() };
    return this.defaultId.id;
  }

  clearCache(): void { this.hostCache.clear(); this.defaultId = null; }
}

@Injectable()
export class StoreResolverMiddleware implements NestMiddleware {
  constructor(private readonly stores: StoresService) {}
  async use(req: Request & { storeId?: number | null }, _res: Response, next: NextFunction): Promise<void> {
    try { req.storeId = await this.stores.resolve((req.headers['x-store-host'] as string) || req.headers.host); }
    catch { req.storeId = null; }
    next();
  }
}
