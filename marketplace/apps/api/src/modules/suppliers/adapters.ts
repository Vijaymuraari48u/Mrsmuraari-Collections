import { BadRequestException, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { env } from '../../config/env';

/** Normalised supplier product, independent of each supplier's API format. */
export interface SupplierItem {
  externalId: string; name: string; description: string | null; categoryId: string | null; categoryName: string | null;
  images: string[]; cost: number; mrp: number | null; stock: number;
  variants: Array<{ externalId: string; sku: string | null; size: string | null; color: string | null; cost: number; stock: number; image: string | null }>;
  raw: unknown;
}
export interface SupplierOrderLine { externalProductId: string; externalVariantId: string | null; quantity: number; size: string | null; color: string | null; unitCost: number; customerPrice: number; name: string }
export interface SupplierOrderRequest {
  idempotencyKey: string; orderNumber: string; paymentType: 'prepaid' | 'cod'; codAmount: number;
  customer: { name: string; phone: string; email: string; address: string; city: string; state: string; pincode: string; country: string };
  lines: SupplierOrderLine[];
}

export interface SupplierAdapter {
  readonly code: string;
  configured(): boolean;
  test(): Promise<{ ok: boolean; message: string }>;
  listProducts(page: number, limit: number, search?: string): Promise<{ items: SupplierItem[]; total: number; lastPage: number }>;
  getProduct(externalId: string): Promise<SupplierItem | null>;
  createOrder(req: SupplierOrderRequest): Promise<{ externalOrderId: string | null; raw: unknown }>;
  tracking(externalOrderId: string): Promise<{ status: string | null; courier: string | null; awb: string | null; trackingUrl: string | null; raw: unknown }>;
}

const num = (...vals: unknown[]): number => { for (const v of vals) { const n = Number(v); if (v !== null && v !== undefined && v !== '' && Number.isFinite(n)) return n; } return 0; };
const str = (...vals: unknown[]): string | null => { for (const v of vals) if (typeof v === 'string' && v.trim()) return v.trim(); else if (typeof v === 'number') return String(v); return null; };

/**
 * SheScale reseller API. The legacy integration showed the API returns
 * slightly different shapes per endpoint/version, so parsing is defensive.
 */
export class SheScaleAdapter implements SupplierAdapter {
  readonly code = 'shescale';
  private readonly log = new Logger('SheScale');
  constructor(private readonly prisma: PrismaService, private readonly supplierId: number) {}

  configured(): boolean { return !!(env.shescale.baseUrl && env.shescale.apiKey); }

  private async request<T = any>(method: 'GET' | 'POST', endpoint: string, params?: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: T }> {
    // Without credentials, say so plainly instead of failing with "Invalid URL" (shown to admins as "Something went wrong").
    if (!this.configured()) throw new BadRequestException('SheScale is not connected yet: add SHESCALE_API_BASE_URL and SHESCALE_API_KEY to the server settings.');
    const url = new URL(`${env.shescale.baseUrl}/${endpoint.replace(/^\//, '')}`);
    if (method === 'GET' && params) for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    const started = Date.now();
    let status = 0; let text = ''; let err: string | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { method, headers: { Authorization: `Bearer ${env.shescale.apiKey}`, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: method === 'POST' ? JSON.stringify(params ?? {}) : undefined, signal: AbortSignal.timeout(25_000) });
        status = res.status; text = await res.text(); err = null;
        if (status >= 500 && attempt < 2) { await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); continue; }
        break;
      } catch (e) { err = (e as Error).message; if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); }
    }
    await this.prisma.supplierApiLog.create({ data: { supplierId: this.supplierId, endpoint: url.pathname, method, requestPayload: method === 'POST' ? JSON.stringify(params).slice(0, 20000) : url.search,
      responseStatus: status || null, responseBody: text.slice(0, 20000), errorMessage: err, durationMs: Date.now() - started } }).catch(() => undefined);
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    return { ok: status >= 200 && status < 300 && data?.success !== false, status, data };
  }

  private unwrapList(root: any): any[] {
    let items = root?.data ?? root?.products ?? root?.items ?? root;
    for (const k of ['products', 'items', 'data']) if (items && !Array.isArray(items) && Array.isArray(items[k])) items = items[k];
    return Array.isArray(items) ? items.filter((x) => x && typeof x === 'object') : [];
  }

  normalise(p: any): SupplierItem {
    const pricing = p?.pricing ?? {};
    const variantsRaw: any[] = Array.isArray(p?.variants) ? p.variants : [];
    const images = [p?.images, p?.image_urls, p?.gallery].flat().filter(Boolean).map((i: any) => (typeof i === 'string' ? i : i?.url ?? i?.src)).filter(Boolean);
    if (p?.image) images.unshift(typeof p.image === 'string' ? p.image : p.image.url);
    const variants = variantsRaw.map((v) => ({
      externalId: String(v.variant_id ?? v.id ?? v.sku ?? `${v.size ?? ''}-${v.color ?? v.colour ?? ''}`),
      sku: str(v.sku), size: str(v.size), color: str(v.color, v.colour),
      cost: num(v.supplier_price, v.cost_price, v.reseller_price, v.price), stock: Math.max(0, Math.floor(num(v.available_stock, v.stock, v.inventory, v.quantity))),
      image: str(v.image, Array.isArray(v.images) ? v.images[0] : null),
    }));
    const stock = variants.length ? variants.reduce((s, v) => s + v.stock, 0) : Math.max(0, Math.floor(num(p?.available_stock, p?.stock, p?.inventory?.available, p?.inventory, p?.quantity)));
    return {
      externalId: String(p?.uuid ?? p?.id ?? p?.product_id), name: str(p?.title, p?.name) ?? 'Untitled', description: str(p?.description),
      categoryId: str(p?.category_id, p?.category?.id), categoryName: str(p?.category_name, p?.category?.name),
      images: [...new Set(images as string[])], cost: num(p?.supplier_price, p?.supplierPrice, p?.cost_price, p?.reseller_price, p?.wholesale_price, pricing.supplierPrice, pricing.cost_price, p?.price),
      mrp: num(p?.mrp, p?.retail_price, pricing.mrp) || null, stock, variants, raw: p,
    };
  }

  async test() {
    const r = await this.request('GET', 'account/wallet');
    return { ok: r.ok, message: r.ok ? 'Connected to SheScale.' : `SheScale responded with ${r.status || 'no response'}.` };
  }

  async listProducts(page: number, limit: number, search?: string) {
    for (const ep of ['products', 'catalog/products']) {
      const r = await this.request('GET', ep, { page, limit, search });
      if (!r.ok) continue;
      const items = this.unwrapList(r.data).map((p) => this.normalise(p));
      const meta = r.data?.meta ?? r.data?.pagination ?? r.data?.data?.meta ?? {};
      const total = num(meta.total, meta.total_items, items.length);
      return { items, total, lastPage: Math.max(1, num(meta.last_page, meta.total_pages, Math.ceil(total / limit))) };
    }
    throw new Error('Failed to retrieve products from SheScale catalogue.');
  }

  async getProduct(externalId: string) {
    for (const ep of [`products/${externalId}`, `catalog/products/${externalId}`, `products/detail/${externalId}`]) {
      const r = await this.request('GET', ep);
      if (r.ok) { const d = r.data?.data?.product ?? r.data?.data ?? r.data?.product ?? r.data; if (d && typeof d === 'object') return this.normalise(d); }
    }
    return null;
  }

  async createOrder(req: SupplierOrderRequest) {
    const r = await this.request('POST', 'orders/create', {
      reference_id: req.orderNumber, idempotency_key: req.idempotencyKey, payment_type: req.paymentType, cod_amount: req.codAmount,
      shipping: { name: req.customer.name, phone: req.customer.phone, email: req.customer.email, address: req.customer.address, city: req.customer.city,
        state: req.customer.state, pincode: req.customer.pincode, country: req.customer.country },
      items: req.lines.map((l) => ({ product_id: l.externalProductId, variant_id: l.externalVariantId, quantity: l.quantity, size: l.size, color: l.color, selling_price: l.customerPrice })),
    });
    if (!r.ok) throw new Error(r.data?.message ?? `SheScale order failed (${r.status})`);
    return { externalOrderId: str(r.data?.data?.order_id, r.data?.order_id, r.data?.data?.id), raw: r.data };
  }

  async tracking(externalOrderId: string) {
    const r = await this.request('GET', `orders/${externalOrderId}/tracking`);
    const d = r.data?.data ?? r.data ?? {};
    return { status: str(d.status, d.tracking_status), courier: str(d.courier_name, d.courier), awb: str(d.awb_number, d.awb), trackingUrl: str(d.tracking_url), raw: r.data };
  }
}
