import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { promises as fs } from 'fs';
import { ImportJob, Prisma, ProductStatus, SellerType } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { JobsService } from '../../common/infra/jobs.service';
import { StorageService } from '../../common/infra/storage.service';
import { CatalogService, OfferInput, VariantInput } from './catalog.service';
import { InventoryService } from './inventory.service';
import { CategoryMapperService, MatchKind, categoryKey } from './category-mapper.service';
import { ImageFetcherService } from './image-fetcher.service';
import { slugify } from '../../common/util';

// ───────────────────────── columns ─────────────────────────

/** Our field name -> header spellings accepted in uploaded files (compared after normalising). */
export const COLUMN_ALIASES = {
  product_code: ['product_code', 'handle', 'parent_sku', 'style_code', 'group_code', 'product_handle', 'design_no', 'design_number'],
  name: ['name', 'product_name', 'title', 'product_title'],
  sku: ['sku', 'variant_sku', 'item_sku', 'sku_code', 'sku_id'],
  description: ['description', 'product_description', 'long_description', 'details'],
  highlights: ['highlights', 'short_description', 'key_features', 'features'],
  seo_title: ['seo_title', 'meta_title', 'page_title'],
  meta_description: ['meta_description', 'seo_description'],
  focus_keywords: ['focus_keywords', 'focus_keyword', 'keywords', 'seo_keywords', 'meta_keywords'],
  mrp: ['mrp', 'max_retail_price', 'compare_at_price', 'list_price', 'mrp_rs', 'mrp_inr'],
  price: ['price', 'selling_price', 'sale_price', 'offer_price', 'selling_price_rs', 'selling_price_inr'],
  cost_price: ['cost_price', 'purchase_price', 'buying_price', 'cost', 'purchase_price_rs', 'purchase_price_inr'],
  gst_rate: ['gst_rate', 'gst', 'gst_percent', 'gst_percentage', 'tax_rate', 'gst_rate_percent'],
  hsn_code: ['hsn_code', 'hsn', 'hsn_sac', 'hsn_sac_code'],
  category: ['category', 'main_category', 'parent_category', 'supplier_category', 'category_name', 'category_path'],
  subcategory: ['subcategory', 'sub_category', 'child_category', 'sub_category_name'],
  brand: ['brand', 'brand_name'],
  tags: ['tags', 'product_tags'],
  image: ['image', 'main_image', 'image_url', 'primary_image', 'featured_image', 'main_image_url'],
  images: ['images', 'image_urls', 'gallery', 'gallery_images', 'additional_images', 'other_images', 'more_images'],
  variant_image: ['variant_image', 'variant_image_url', 'colour_image', 'color_image'],
  color: ['color', 'colour', 'product_colour', 'product_color', 'shade'],
  size: ['size', 'product_size'],
  stock: ['stock', 'quantity', 'qty', 'stock_quantity', 'inventory', 'stock_qty', 'available_quantity'],
  weight_kg: ['weight_kg', 'weight', 'weight_in_kg', 'shipping_weight_kg'],
  weight_g: ['weight_g', 'weight_grams', 'weight_in_grams', 'weight_gm', 'weight_gms'],
  length_cm: ['length_cm', 'length'],
  width_cm: ['width_cm', 'width', 'breadth_cm', 'breadth'],
  height_cm: ['height_cm', 'height'],
  status: ['status', 'product_status', 'visibility'],
  supplier: ['supplier', 'supplier_code', 'supplier_name', 'source'],
  supplier_product_id: ['supplier_product_id', 'external_id', 'supplier_item_id', 'vendor_product_id', 'supplier_sku_id'],
  barcode: ['barcode', 'ean', 'upc', 'gtin'],
  fabric: ['fabric', 'material'],
  occasion: ['occasion'],
  pattern: ['pattern', 'work', 'work_type'],
} as const;
export type Field = keyof typeof COLUMN_ALIASES;
type Rec = Partial<Record<Field, string>>;
const normHeader = (h: string) => String(h ?? '').toLowerCase().replace(/[%₹()]/g, ' ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const HEADER_TO_FIELD = new Map<string, Field>(Object.entries(COLUMN_ALIASES).flatMap(([f, names]) => names.map((n) => [n, f as Field] as [string, Field])));

/** Columns in the downloadable template, in order, with a short explanation. */
export const TEMPLATE_COLUMNS: Array<[string, string]> = [
  ['product_code', 'Groups rows into one product. Every size/colour row of the same product uses the same code.'],
  ['name', 'Product name (required for new products).'],
  ['sku', 'Unique code for this size/colour. Re-uploading the same SKU updates it instead of creating a duplicate.'],
  ['description', 'Full description. Simple HTML (<p>, <b>, <ul>) is allowed.'],
  ['highlights', 'Short key points.'],
  ['category', 'Category name. Supplier names are matched to our categories; you confirm anything unclear in the preview.'],
  ['subcategory', 'Optional subcategory under the category.'],
  ['brand', 'Optional brand name.'],
  ['color', 'Colour of this row.'],
  ['size', 'Size of this row (e.g. S, M, Free Size).'],
  ['mrp', 'Maximum retail price in rupees.'],
  ['price', 'Selling price in rupees (cannot be above MRP).'],
  ['cost_price', 'Purchase price in rupees (private, never shown to customers).'],
  ['stock', 'Quantity in stock (whole number).'],
  ['gst_rate', 'GST percent: 0, 3, 5, 12, 18, 28 or 40.'],
  ['hsn_code', 'HSN code, 4 to 8 digits.'],
  ['weight_kg', 'Shipping weight in kg (e.g. 0.6). Use a weight_g column instead for grams.'],
  ['image', 'Main image link.'],
  ['images', 'More image links, separated by | in one cell.'],
  ['variant_image', 'Optional picture for just this colour/size.'],
  ['seo_title', 'Search engine title (up to about 60 characters).'],
  ['meta_description', 'Search engine description (up to about 160 characters).'],
  ['focus_keywords', 'Main keyword first, then others, separated by commas.'],
  ['tags', 'Comma-separated tags.'],
  ['status', 'active, draft, inactive or archived. Empty = active.'],
  ['supplier', 'Optional supplier code, used with supplier_product_id to avoid duplicates.'],
  ['supplier_product_id', "Optional: the supplier's own product ID."],
  ['fabric', 'Optional attribute.'],
  ['occasion', 'Optional attribute.'],
];

const GST_SLABS = [0, 0.1, 0.25, 1.5, 3, 5, 6, 12, 18, 28, 40];
const STATUS_WORDS: Record<string, ProductStatus> = {
  active: 'ACTIVE', published: 'ACTIVE', live: 'ACTIVE', enabled: 'ACTIVE', enable: 'ACTIVE', yes: 'ACTIVE', '1': 'ACTIVE', visible: 'ACTIVE',
  draft: 'DRAFT', pending: 'DRAFT', inactive: 'INACTIVE', hidden: 'INACTIVE', disabled: 'INACTIVE', disable: 'INACTIVE', no: 'INACTIVE', '0': 'INACTIVE',
  out_of_stock: 'OUT_OF_STOCK', outofstock: 'OUT_OF_STOCK', sold_out: 'OUT_OF_STOCK', archived: 'ARCHIVED', archive: 'ARCHIVED', deleted: 'ARCHIVED',
};
const MAX_ROWS = 20_000;

// ───────────────────────── types ─────────────────────────

export interface ImportOptions {
  /** Copy images from links into our storage (recommended). */
  downloadImages?: boolean;
  /** "manual" = our own stock, edited by staff. A supplier id = stock belongs to that supplier and is kept by supplier sync. */
  stockOwner?: 'manual' | number;
  /** Status for rows that leave status empty. */
  defaultStatus?: ProductStatus;
  /** Update products that already exist (matched by SKU / supplier product id). Off = skip them. */
  updateExisting?: boolean;
  /** Supplier code applied to rows without a supplier column. */
  supplierCode?: string;
  /** Vendor uploads are saved straight away after validation (no preview step). */
  autoCommit?: boolean;
}
interface Row { n: number; raw: Record<string, string>; r: Rec }
interface PlanVariant { n: number; sku: string; size: string | null; color: string | null; mrp?: number; price?: number; cost?: number | null; stock?: number; image?: string | null; images: string[]; barcode?: string | null }
interface PlanProduct {
  key: string; rows: Row[]; name: string; existingId: number | null; errors: string[]; warnings: string[];
  categoryKey: string; categoryLabel: string; source: string; externalId: string | null; head: Rec; variants: PlanVariant[];
  images: string[]; status: ProductStatus | null;
}
interface CategorySummary { key: string; label: string; source: string; products: number; categoryId: number | null; categoryPath: string | null; kind: MatchKind; note?: string }
interface FailedRow { row: number; error: string; data: Record<string, string> }
type Owner = { type: 'admin' | 'vendor'; id: number };

// ───────────────────────── value parsing ─────────────────────────

const money = (v?: string): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const t = v.replace(/₹|rs\.?|inr|,|\s/gi, '');
  const x = Number(t); return Number.isFinite(x) ? Math.round(x * 100) / 100 : NaN;
};
const num = (v?: string): number | undefined => { if (v === undefined || v === '') return undefined; const x = Number(v.replace(/,|\s|%|kg|cm|gms?|grams?/gi, '')); return Number.isFinite(x) ? x : NaN; };
const splitList = (v?: string) => String(v ?? '').split(/\s*\|\s*|\r?\n/).map((s) => s.trim()).filter(Boolean);
const isImageRef = (s: string) => /^https?:\/\/[^\s]+$/i.test(s) || /^[\w./-]+\.(jpe?g|png|webp|gif)$/i.test(s);
const cleanSku = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '-');
// Empty stays empty (slugify turns '' into 'item').
const srcKey = (s?: string | null) => (String(s ?? '').trim() ? slugify(String(s)).slice(0, 60) : '');

// ───────────────────────── service ─────────────────────────

@Injectable()
export class ImportService implements OnModuleInit {
  private readonly log = new Logger('Import');
  constructor(private readonly prisma: PrismaService, private readonly jobs: JobsService, private readonly storage: StorageService,
    private readonly catalog: CatalogService, private readonly inventory: InventoryService, private readonly mapper: CategoryMapperService,
    private readonly images: ImageFetcherService) {}

  onModuleInit(): void {
    this.jobs.register('catalog.import.validate', (d: { jobId: number }) => this.validate(d.jobId));
    this.jobs.register('catalog.import', (d: { jobId: number }) => this.process(d.jobId));
    // Restart safety: an import whose heartbeat stopped (server restart / crash) is resumed.
    // Resuming is safe because products are matched by SKU / supplier id (no duplicates).
    this.jobs.register('catalog.import.recover', () => this.recover());
    void this.jobs.repeat('catalog.import.recover', 60_000);
  }

  async recover(): Promise<number> {
    const stale = Date.now() - 90_000;
    const jobs = await this.prisma.importJob.findMany({ where: { kind: 'products', source: 'file', status: { in: ['validating', 'queued', 'running'] } } });
    let n = 0;
    for (const j of jobs) {
      const o = (j.options ?? {}) as { heartbeatAt?: number };
      const last = o.heartbeatAt ?? (j.committedAt ?? j.createdAt).getTime();
      if (last > stale) continue;
      n++;
      this.log.warn(`resuming import ${j.id} (${j.status}, no progress since ${new Date(last).toISOString()})`);
      await this.prisma.importJob.update({ where: { id: j.id }, data: { options: { ...(j.options as object), heartbeatAt: Date.now(), resumed: true } as Prisma.InputJsonValue,
        ...(j.status === 'running' ? { status: 'queued' } : {}) } });
      await this.jobs.enqueue(j.status === 'validating' ? 'catalog.import.validate' : 'catalog.import', { jobId: j.id }, { attempts: 1 });
    }
    return n;
  }

  // ───────── templates ─────────

  private exampleRows(): string[][] {
    const H = TEMPLATE_COLUMNS.map(([c]) => c);
    const row = (o: Partial<Record<string, string>>) => H.map((c) => o[c] ?? '');
    const saree = { product_code: 'MM-KSS-001', name: 'Kanchipuram Silk Saree', description: '<p>Pure silk saree with zari border. Comes with blouse piece.</p>', category: 'Sarees', subcategory: 'Silk Sarees',
      brand: 'MrsMuraari', size: 'Free Size', mrp: '6999', price: '4999', cost_price: '3200', gst_rate: '5', hsn_code: '5007', weight_kg: '0.8', seo_title: 'Kanchipuram Silk Saree with Zari Border',
      meta_description: 'Shop pure Kanchipuram silk saree with rich zari border and blouse piece.', focus_keywords: 'kanchipuram silk saree, silk saree, wedding saree', tags: 'silk,wedding', status: 'active', fabric: 'Silk', occasion: 'Wedding' };
    const kurti = { product_code: 'MM-CK-002', name: 'Cotton Printed Kurti', description: '<p>Breathable cotton kurti.</p>', category: 'Kurtis', mrp: '1499', price: '999', cost_price: '520', gst_rate: '5', hsn_code: '6204', weight_kg: '0.3', status: 'active', fabric: 'Cotton' };
    return [
      row({ ...saree, sku: 'MM-KSS-001-RED', color: 'Red', stock: '5', image: 'https://example.com/saree-red-1.jpg', images: 'https://example.com/saree-red-2.jpg|https://example.com/saree-red-3.jpg', variant_image: 'https://example.com/saree-red-1.jpg' }),
      row({ product_code: 'MM-KSS-001', sku: 'MM-KSS-001-GREEN', color: 'Green', size: 'Free Size', mrp: '6999', price: '4999', stock: '3', variant_image: 'https://example.com/saree-green-1.jpg' }),
      row({ ...kurti, sku: 'MM-CK-002-BLUE-M', color: 'Blue', size: 'M', stock: '10', image: 'https://example.com/kurti-blue.jpg' }),
      row({ product_code: 'MM-CK-002', sku: 'MM-CK-002-BLUE-L', color: 'Blue', size: 'L', mrp: '1499', price: '999', stock: '8' }),
    ];
  }

  async templateCsv(): Promise<string> {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    return `${[TEMPLATE_COLUMNS.map(([c]) => c), ...this.exampleRows()].map((r) => r.map(esc).join(',')).join('\n')}\n`;
  }

  async templateXlsx(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Products', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.addRow(TEMPLATE_COLUMNS.map(([c]) => c));
    this.exampleRows().forEach((r) => ws.addRow(r));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7A1F3D' } };
    ws.columns.forEach((c, i) => { c.width = Math.min(48, Math.max(12, TEMPLATE_COLUMNS[i][0].length + 4)); });
    // Keep SKUs, codes and HSN as text so Excel does not turn them into numbers or dates.
    ['product_code', 'sku', 'hsn_code', 'supplier_product_id'].forEach((name) => { const idx = TEMPLATE_COLUMNS.findIndex(([c]) => c === name) + 1; if (idx) ws.getColumn(idx).numFmt = '@'; });
    const help = wb.addWorksheet('Instructions');
    help.addRow(['Column', 'What to enter']).font = { bold: true };
    TEMPLATE_COLUMNS.forEach(([c, d]) => help.addRow([c, d]));
    help.addRow([]);
    [
      'One row per size/colour. Rows with the same product_code become one product with variants.',
      'Put several image links in one cell separated by |  (example: https://a.jpg|https://b.jpg).',
      'Upload, check the preview, choose categories for anything unmatched, then press Import.',
      'Re-uploading the same file updates existing products (matched by SKU or supplier product id); it never creates duplicates.',
      'Failed rows can be downloaded, corrected and uploaded again.',
    ].forEach((t) => help.addRow(['Tip', t]));
    help.getColumn(1).width = 22; help.getColumn(2).width = 110;
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  // ───────── job lifecycle ─────────

  async start(file: { buffer: Buffer; mimetype: string; size: number; originalname: string }, owner: Owner, options: ImportOptions = {}, extra: { sync?: boolean; parentJobId?: number } = {}) {
    const lower = file.originalname.toLowerCase();
    const isCsv = lower.endsWith('.csv'); const isXlsx = lower.endsWith('.xlsx');
    if (!isCsv && !isXlsx) throw new BadRequestException('Upload a .csv or .xlsx file (Excel: File > Save As > Excel Workbook).');
    if (!file.size) throw new BadRequestException('The file is empty.');
    const opts: ImportOptions = {
      downloadImages: options.downloadImages ?? true,
      stockOwner: owner.type === 'vendor' ? 'manual' : options.stockOwner ?? 'manual',
      defaultStatus: options.defaultStatus && Object.values(ProductStatus).includes(options.defaultStatus) ? options.defaultStatus : 'ACTIVE',
      updateExisting: options.updateExisting ?? true,
      supplierCode: options.supplierCode ? srcKey(options.supplierCode) : undefined,
      autoCommit: owner.type === 'vendor' ? true : !!options.autoCommit,
    };
    if (typeof opts.stockOwner === 'number') {
      const sup = await this.prisma.supplier.findUnique({ where: { id: opts.stockOwner } });
      if (!sup) throw new BadRequestException('Choose a valid supplier for supplier stock.');
      opts.supplierCode = opts.supplierCode ?? srcKey(sup.code);
    }
    const key = await this.storage.save('imports', { buffer: file.buffer, size: file.size, mimetype: isCsv ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, 50 * 1024 * 1024);
    const job = await this.prisma.importJob.create({ data: {
      kind: 'products', ownerType: owner.type, ownerId: owner.id, filename: key, originalName: file.originalname.slice(0, 255), status: 'validating',
      options: opts as Prisma.InputJsonValue, parentJobId: extra.parentJobId ?? null } });
    if (extra.sync) { await this.validate(job.id); return this.view(await this.prisma.importJob.findUniqueOrThrow({ where: { id: job.id } })); }
    await this.jobs.enqueue('catalog.import.validate', { jobId: job.id }, { attempts: 1 });
    return this.view(job);
  }

  /** Job as returned to the panels (large JSON blobs trimmed). */
  view(job: ImportJob) {
    const { failedRows, filename: _f, ...rest } = job;
    return { ...rest, failedRowCount: Array.isArray(failedRows) ? failedRows.length : 0, createdCount: Array.isArray(job.createdIds) ? job.createdIds.length : 0 };
  }

  async get(id: number, owner?: Owner) {
    const job = await this.prisma.importJob.findUnique({ where: { id } });
    if (!job || (owner && (job.ownerType !== owner.type || job.ownerId !== owner.id))) throw new NotFoundException('Import not found');
    return job;
  }

  async list(owner?: Owner, take = 20) {
    const rows = await this.prisma.importJob.findMany({ where: { kind: 'products', ...(owner ? { ownerType: owner.type, ownerId: owner.id } : {}) }, orderBy: { id: 'desc' }, take,
      select: { id: true, status: true, originalName: true, ownerType: true, totalRows: true, totalProducts: true, processed: true, created: true, updated: true, failed: true, warnings: true, createdAt: true, finishedAt: true, parentJobId: true } });
    return rows;
  }

  /** Confirm a previewed import. `categories` maps preview category keys to our category ids (null = leave without category). */
  async commit(id: number, input: { categories?: Record<string, number | null>; remember?: boolean }, actorId?: number) {
    const job = await this.get(id);
    if (job.status !== 'preview') throw new ConflictException(`This import is ${job.status}; only a previewed import can be started.`);
    const preview = (job.preview ?? {}) as { categories?: CategorySummary[] };
    const decisions: Record<string, number | null> = {};
    const valid = new Set((await this.prisma.category.findMany({ select: { id: true } })).map((c) => c.id));
    for (const c of preview.categories ?? []) {
      const id2 = `${c.source}|${c.key}`;
      const chosen = input.categories && id2 in input.categories ? input.categories[id2] : c.categoryId;
      if (chosen !== null && chosen !== undefined && !valid.has(Number(chosen))) throw new BadRequestException(`Category #${chosen} no longer exists.`);
      decisions[id2] = chosen === undefined || chosen === null ? null : Number(chosen);
      // Remember explicit choices so the next file from this source maps automatically.
      if ((input.remember ?? true) && decisions[id2] && c.key && input.categories && id2 in input.categories && decisions[id2] !== null) {
        // Choices for plain files (no supplier) apply everywhere; supplier choices stay with that supplier.
        await this.mapper.remember(!c.source || c.source === 'file' ? 'any' : c.source, c.label, c.key, decisions[id2]!, actorId);
      }
    }
    const opts = (job.options ?? {}) as ImportOptions;
    const updated = await this.prisma.importJob.update({ where: { id }, data: { status: 'queued', committedAt: new Date(), options: { ...opts, categoryDecisions: decisions } as Prisma.InputJsonValue } });
    await this.jobs.enqueue('catalog.import', { jobId: id }, { attempts: 1 });
    return this.view(updated);
  }

  async cancel(id: number) {
    const job = await this.get(id);
    if (!['preview', 'validating'].includes(job.status)) throw new ConflictException('Only an import that has not started can be cancelled.');
    return this.view(await this.prisma.importJob.update({ where: { id }, data: { status: 'cancelled', finishedAt: new Date() } }));
  }

  // ───────── admin page API (Product Import page) ─────────

  /** Upload + validate in one request; returns the job in "preview" state. Nothing is saved yet. */
  async previewFile(file: { buffer: Buffer; mimetype: string; size: number; originalname: string }, owner: Owner,
    o: { source?: string; duplicateAction?: 'update' | 'skip'; defaultStatus?: ProductStatus; downloadImages?: boolean; stockOwner?: 'manual' | number }) {
    const source = o.source && o.source !== 'file' ? o.source : undefined;
    return this.start(file, owner, { supplierCode: source, updateExisting: o.duplicateAction !== 'skip', defaultStatus: o.defaultStatus,
      downloadImages: o.downloadImages ?? true, stockOwner: o.stockOwner ?? 'manual' }, { sync: true });
  }

  /** Confirm from the page: body = { options?, categoryMappings?: [{ externalName, categoryId }] }. */
  async commitPreview(id: number, body: { options?: { duplicateAction?: string; defaultStatus?: ProductStatus; downloadImages?: boolean }; categoryMappings?: Array<{ externalName: string; categoryId: number }> }, actorId?: number) {
    const job = await this.get(id);
    if (job.status !== 'preview') throw new ConflictException(`This import is ${job.status}; only a previewed import can be started.`);
    if (body?.options) {
      const opts = (job.options ?? {}) as ImportOptions;
      const next: ImportOptions = { ...opts,
        updateExisting: body.options.duplicateAction ? body.options.duplicateAction !== 'skip' : opts.updateExisting,
        defaultStatus: body.options.defaultStatus && Object.values(ProductStatus).includes(body.options.defaultStatus) ? body.options.defaultStatus : opts.defaultStatus,
        downloadImages: body.options.downloadImages ?? opts.downloadImages };
      await this.prisma.importJob.update({ where: { id }, data: { options: next as Prisma.InputJsonValue } });
    }
    const cats = ((job.preview ?? {}) as { categories?: CategorySummary[] }).categories ?? [];
    const chosen: Record<string, number | null> = {};
    for (const m of body?.categoryMappings ?? []) {
      if (!m || !(Number(m.categoryId) > 0)) continue;
      cats.filter((c) => c.label === m.externalName || `${c.source}|${c.key}` === m.externalName).forEach((c) => { chosen[`${c.source}|${c.key}`] = Number(m.categoryId); });
    }
    return this.commit(id, { categories: chosen, remember: true }, actorId);
  }

  failedRowsCsv(id: number, owner?: Owner) { return this.failedCsv(id, owner); }

  /**
   * Re-import corrected rows (edited on the page) as a new job linked to the original.
   * Products that already succeeded are matched by SKU / supplier id, so nothing is duplicated.
   */
  async retryFailed(id: number, rows: Array<Record<string, string>>, owner: Owner, _sync = false) {
    const parent = await this.get(id);
    if (!Array.isArray(rows) || !rows.length) throw new BadRequestException('There are no rows to re-import.');
    if (rows.length > MAX_ROWS) throw new BadRequestException(`Re-import at most ${MAX_ROWS} rows at a time.`);
    const cols = ((parent.columns ?? []) as string[]).filter(Boolean);
    const headers = cols.length ? cols : Array.from(new Set(rows.flatMap((r) => Object.keys(r ?? {}))));
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r?.[h])).join(','))].join('\n') + '\n';
    const buf = Buffer.from(csv, 'utf8');
    const opts = (parent.options ?? {}) as ImportOptions & { categoryDecisions?: Record<string, number | null> };
    const child = await this.start({ buffer: buf, size: buf.length, mimetype: 'text/csv', originalname: `retry-of-job-${id}.csv` }, owner,
      { ...opts, autoCommit: false }, { sync: true, parentJobId: id });
    if (child.status !== 'preview') return child;
    // Reuse the category choices made for the original file, then start straight away.
    return this.commit(child.id, { categories: opts.categoryDecisions ?? {}, remember: false });
  }

  async listCategoryMappings() {
    return this.prisma.categoryMapping.findMany({ orderBy: [{ source: 'asc' }, { externalName: 'asc' }], include: { category: { select: { id: true, name: true } } } });
  }

  async saveCategoryMappings(mappings: Array<{ source?: string; externalName: string; categoryId: number }>, actorId?: number) {
    let saved = 0;
    for (const m of mappings) {
      if (!m?.externalName?.trim() || !(Number(m.categoryId) > 0)) continue;
      if (!(await this.prisma.category.findUnique({ where: { id: Number(m.categoryId) } }))) throw new BadRequestException(`Category #${m.categoryId} does not exist.`);
      const k = categoryKey(m.externalName);
      await this.mapper.remember(m.source || 'any', k.label, k.key, Number(m.categoryId), actorId);
      saved++;
    }
    return { saved };
  }

  async deleteCategoryMapping(id: number) {
    await this.prisma.categoryMapping.delete({ where: { id } }).catch(() => { throw new NotFoundException('Mapping not found'); });
    return { ok: true };
  }

  /** CSV of the failed rows with the original columns plus an "error" column, ready to fix and upload again. */
  async failedCsv(id: number, owner?: Owner): Promise<string> {
    const job = await this.get(id, owner);
    const rows = (job.failedRows ?? []) as unknown as FailedRow[];
    const cols = ((job.columns ?? []) as string[]).filter(Boolean);
    const headers = cols.length ? cols : Array.from(new Set(rows.flatMap((r) => Object.keys(r.data))));
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [[...headers, 'error', 'source_row'].map(esc).join(',')];
    for (const r of rows) lines.push([...headers.map((h) => r.data[h] ?? ''), r.error, r.row].map(esc).join(','));
    return `\uFEFF${lines.join('\n')}\n`;
  }

  /**
   * Rollback: products this import CREATED are deleted while nobody has ordered them;
   * ordered ones are archived (hidden) so order history stays intact.
   * Products it updated keep their new values (previous values are not stored).
   */
  async rollbackJob(id: number) {
    const job = await this.get(id);
    if (job.status !== 'completed') throw new ConflictException('Only a completed import can be rolled back.');
    const ids = ((job.createdIds ?? []) as number[]).filter(Number.isInteger);
    // Order lines point at a product directly (legacy orders) or through an offer; check both.
    const ordered = ids.length ? await this.prisma.orderItem.findMany({ where: { OR: [{ productId: { in: ids } }, { offer: { productId: { in: ids } } }] }, select: { productId: true, offer: { select: { productId: true } } } }) : [];
    const keep = Array.from(new Set(ordered.flatMap((o) => [o.productId, o.offer?.productId]).filter((x): x is number => !!x && ids.includes(x))));
    const del = ids.filter((x) => !keep.includes(x));
    for (let i = 0; i < del.length; i += 500) await this.prisma.product.deleteMany({ where: { id: { in: del.slice(i, i + 500) } } });
    if (keep.length) await this.prisma.product.updateMany({ where: { id: { in: keep } }, data: { status: ProductStatus.ARCHIVED } });
    await this.prisma.importJob.update({ where: { id }, data: { status: 'rolled_back' } });
    return { deleted: del.length, archived: keep.length, archivedIds: keep };
  }

  // ───────── reading files ─────────

  private cellText(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === 'object') {
      const o = v as Record<string, any>;
      if (Array.isArray(o.richText)) return o.richText.map((t: any) => t.text ?? '').join('');
      if ('result' in o) return this.cellText(o.result);
      if ('text' in o) return this.cellText(o.text);
      if ('hyperlink' in o) return String(o.hyperlink);
      if ('error' in o) return '';
      return '';
    }
    return String(v);
  }

  /** Reads the file into rows keyed by the ORIGINAL headers; finds the header row and the products sheet automatically. */
  private async readFile(key: string): Promise<{ headers: string[]; rows: Array<{ n: number; raw: Record<string, string> }> }> {
    const full = this.storage.pathFor(key);
    if (!full) throw new BadRequestException('Import file not found.');
    const known = (h: string) => HEADER_TO_FIELD.has(normHeader(h));
    if (key.endsWith('.csv')) {
      const buf = await fs.readFile(full);
      const matrix = parse(buf, { bom: true, skip_empty_lines: true, relax_column_count: true, relax_quotes: true, trim: true, delimiter: [',', ';', '\t'] }) as string[][];
      const hi = matrix.slice(0, 10).findIndex((r) => r.filter(known).length >= 2);
      if (hi < 0) throw new Error('Could not find the header row. The first row must contain column names such as name, sku, price.');
      const headers = matrix[hi].map((h) => String(h).trim());
      return { headers, rows: matrix.slice(hi + 1).map((cells, i) => ({ n: hi + i + 2, raw: Object.fromEntries(headers.map((h, j) => [h, String(cells[j] ?? '').trim()])) }))
        .filter((r) => Object.values(r.raw).some(Boolean)) };
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(full);
    for (const ws of wb.worksheets) {
      let hi = 0; let headers: string[] = [];
      for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
        const hs: string[] = [];
        ws.getRow(r).eachCell({ includeEmpty: true }, (c, i) => { hs[i] = this.cellText(c.value).trim(); });
        if (hs.filter((h) => h && known(h)).length >= 2) { hi = r; headers = hs; break; }
      }
      if (!hi) continue;
      const rows: Array<{ n: number; raw: Record<string, string> }> = [];
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        if (n <= hi) return;
        const raw: Record<string, string> = {};
        headers.forEach((h, i) => { if (h) raw[h] = this.cellText(row.getCell(i).value).trim(); });
        if (Object.values(raw).some(Boolean)) rows.push({ n, raw });
      });
      return { headers: headers.filter(Boolean), rows };
    }
    throw new Error('No sheet with product columns was found. The first row must contain column names such as name, sku, price.');
  }

  // ───────── planning (shared by preview and import) ─────────

  private async plan(job: ImportJob) {
    const opts = (job.options ?? {}) as ImportOptions;
    const { headers, rows: rawRows } = await this.readFile(job.filename!);
    if (rawRows.length > MAX_ROWS) throw new Error(`The file has ${rawRows.length} rows; split it into files of up to ${MAX_ROWS} rows.`);
    const fieldOf = new Map<string, Field>(); const ignored: string[] = [];
    headers.forEach((h) => { const f = HEADER_TO_FIELD.get(normHeader(h)); if (f && ![...fieldOf.values()].includes(f)) fieldOf.set(h, f); else if (!f) ignored.push(h); });
    if (![...fieldOf.values()].some((f) => f === 'name' || f === 'sku' || f === 'product_code')) throw new Error('The file needs at least a name, sku or product_code column.');
    const rows: Row[] = rawRows.map(({ n, raw }) => {
      const r: Rec = {};
      for (const [h, f] of fieldOf) if (raw[h] !== undefined && raw[h] !== '') r[f] = raw[h];
      return { n, raw, r };
    });

    const failedRows: FailedRow[] = [];
    // Group rows into products: product_code, else supplier product id, else name.
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      const sup = srcKey(row.r.supplier) || opts.supplierCode || 'file';
      const k = row.r.product_code ? `code:${slugify(row.r.product_code)}` : row.r.supplier_product_id ? `ext:${sup}:${row.r.supplier_product_id}` : row.r.name ? `name:${slugify(row.r.name)}` : row.r.sku ? `sku:${cleanSku(row.r.sku)}` : '';
      if (!k) { failedRows.push({ row: row.n, error: 'Row has no product_code, name or sku', data: row.raw }); continue; }
      groups.set(k, [...(groups.get(k) ?? []), row]);
    }

    const vendorId = job.ownerType === 'vendor' ? job.ownerId : null;
    const products: PlanProduct[] = [];
    const skuOwner = new Map<string, string>();
    for (const [key, list] of groups) {
      const head: Rec = {};
      for (const { r } of list) for (const [f, v] of Object.entries(r) as Array<[Field, string]>) if (head[f] === undefined && v) head[f] = v;
      const errors: string[] = []; const warnings: string[] = [];
      const source = srcKey(head.supplier) || opts.supplierCode || 'file';
      const handle = slugify(head.product_code || head.name || head.supplier_product_id || list[0].r.sku || 'product').slice(0, 150);
      const variants: PlanVariant[] = []; const combos = new Set<string>();
      const allImages: string[] = [];
      const addImages = (vals: string[], into: string[]) => { for (const v of vals) { if (!isImageRef(v)) { warnings.push(`Row ${list[0].n}: "${v.slice(0, 60)}" is not an image link; skipped`); continue; } if (!into.includes(v)) into.push(v); } };
      for (const { n, r } of list) {
        const size = r.size?.slice(0, 50) || null; const color = r.color?.slice(0, 50) || null;
        if ((r.size?.length ?? 0) > 50 || (r.color?.length ?? 0) > 50) warnings.push(`Row ${n}: size/colour longer than 50 characters was shortened`);
        const sku = cleanSku(r.sku || `${handle}-${slugify([size, color].filter(Boolean).join('-') || 'default')}`);
        if (sku.length > 100 || !/^[A-Z0-9][A-Z0-9._\-/]*$/.test(sku)) errors.push(`Row ${n}: SKU "${sku.slice(0, 40)}" may use only letters, numbers, - _ . / (max 100)`);
        const combo = `${(size ?? '').toLowerCase()}|${(color ?? '').toLowerCase()}`;
        if (combos.has(combo) && list.length > 1) errors.push(`Row ${n}: size "${size ?? '-'}" / colour "${color ?? '-'}" appears twice in this product`);
        combos.add(combo);
        const prior = skuOwner.get(sku);
        if (prior && prior !== key) errors.push(`Row ${n}: SKU ${sku} is used by another product in this file`);
        else if (prior === key && variants.some((v) => v.sku === sku)) errors.push(`Row ${n}: SKU ${sku} appears twice`);
        skuOwner.set(sku, key);
        const mrp = money(r.mrp); const price = money(r.price); const cost = money(r.cost_price);
        const stockN = num(r.stock);
        if (Number.isNaN(mrp)) errors.push(`Row ${n}: MRP "${r.mrp}" is not a number`);
        if (Number.isNaN(price)) errors.push(`Row ${n}: selling price "${r.price}" is not a number`);
        if (Number.isNaN(cost)) errors.push(`Row ${n}: purchase price "${r.cost_price}" is not a number`);
        if (price !== undefined && !Number.isNaN(price) && price <= 0) errors.push(`Row ${n}: selling price must be more than 0`);
        if (mrp !== undefined && price !== undefined && !Number.isNaN(mrp) && !Number.isNaN(price) && price > mrp) errors.push(`Row ${n}: selling price ₹${price} is above MRP ₹${mrp}`);
        if (cost !== undefined && price !== undefined && !Number.isNaN(cost) && cost > price) warnings.push(`Row ${n}: purchase price ₹${cost} is above selling price ₹${price}`);
        if (stockN !== undefined && (Number.isNaN(stockN) || stockN < 0 || !Number.isInteger(stockN))) errors.push(`Row ${n}: stock "${r.stock}" must be a whole number, 0 or more`);
        const vImages: string[] = []; addImages(splitList(r.variant_image), vImages);
        const rowImgs: string[] = []; addImages([...splitList(r.image), ...splitList(r.images)], rowImgs);
        rowImgs.forEach((u) => { if (!allImages.includes(u)) allImages.push(u); });
        // A row's own picture becomes the variant picture when rows of one product show different pictures.
        const vImg = vImages[0] ?? (list.length > 1 && rowImgs.length ? rowImgs[0] : null);
        variants.push({ n, sku, size, color, mrp: Number.isNaN(mrp) ? undefined : mrp, price: Number.isNaN(price) ? undefined : price, cost: Number.isNaN(cost) ? undefined : cost,
          stock: stockN === undefined || Number.isNaN(stockN) ? undefined : stockN, image: vImg, images: vImages.slice(1), barcode: r.barcode?.slice(0, 64) || null });
      }
      // Product-level checks
      const gst = num(head.gst_rate);
      if (gst !== undefined) {
        const g = !Number.isNaN(gst) && !GST_SLABS.includes(gst) && GST_SLABS.includes(Math.round(gst * 10000) / 100) ? Math.round(gst * 10000) / 100 : gst;
        if (Number.isNaN(g) || !GST_SLABS.includes(g)) errors.push(`GST "${head.gst_rate}" is not a GST rate (use 0, 3, 5, 12, 18, 28 or 40)`);
        else head.gst_rate = String(g);
      }
      if (head.hsn_code && !/^\d{4,8}$/.test(head.hsn_code.replace(/\s/g, ''))) errors.push(`HSN "${head.hsn_code}" must be 4 to 8 digits`);
      const wkg = num(head.weight_kg); const wg = num(head.weight_g);
      if (Number.isNaN(wkg) || Number.isNaN(wg) || (wkg ?? 0) < 0 || (wg ?? 0) < 0) errors.push('Weight must be a positive number');
      else if (wkg === undefined && wg !== undefined) head.weight_kg = String(wg / 1000);
      else if (wkg !== undefined && wkg > 30) warnings.push(`Weight ${wkg} kg looks very heavy; was it grams? Use a weight_g column for grams.`);
      for (const f of ['length_cm', 'width_cm', 'height_cm'] as const) { const x = num(head[f]); if (x !== undefined && (Number.isNaN(x) || x < 0)) errors.push(`${f} must be a positive number`); }
      let status: ProductStatus | null = null;
      if (head.status) { status = STATUS_WORDS[normHeader(head.status)] ?? null; if (!status) errors.push(`Status "${head.status}" is not one of active, draft, inactive, out of stock, archived`); }
      if ((head.seo_title?.length ?? 0) > 70) warnings.push(`SEO title is ${head.seo_title!.length} characters; search engines show about 60`);
      if ((head.meta_description?.length ?? 0) > 170) warnings.push(`Meta description is ${head.meta_description!.length} characters; search engines show about 160`);
      if ((head.name?.length ?? 0) > 255) errors.push('Product name is longer than 255 characters');
      const cat = categoryKey(head.category, head.subcategory);
      products.push({ key, rows: list, name: head.name || '', existingId: null, errors, warnings, categoryKey: cat.key, categoryLabel: cat.label, source, externalId: head.supplier_product_id?.slice(0, 100) || null,
        head, variants, images: allImages, status });
    }

    // ── match existing products (batched) ──
    const allSkus = products.flatMap((p) => p.variants.map((v) => v.sku));
    const skuHits = new Map<string, { productId: number; createdByVendor: number | null }>();
    for (let i = 0; i < allSkus.length; i += 1000) {
      const found = await this.prisma.productVariant.findMany({ where: { sku: { in: allSkus.slice(i, i + 1000) } }, select: { sku: true, productId: true, product: { select: { createdByVendor: true } } } });
      found.forEach((f) => skuHits.set(f.sku, { productId: f.productId, createdByVendor: f.product.createdByVendor }));
    }
    const refs = products.filter((p) => p.externalId && p.source);
    const refHits = new Map<string, number>();
    for (let i = 0; i < refs.length; i += 500) {
      const chunk = refs.slice(i, i + 500);
      const [own, sup] = await Promise.all([
        this.prisma.productExternalRef.findMany({ where: { OR: chunk.map((p) => ({ source: p.source, externalId: p.externalId! })) } }),
        this.prisma.supplierProduct.findMany({ where: { productId: { not: null }, externalId: { in: chunk.map((p) => p.externalId!) } }, select: { externalId: true, productId: true, supplier: { select: { code: true } } } }),
      ]);
      own.forEach((r) => refHits.set(`${r.source}|${r.externalId}`, r.productId));
      sup.forEach((s) => { const k = `${srcKey(s.supplier.code)}|${s.externalId}`; if (!refHits.has(k) && s.productId) refHits.set(k, s.productId); });
    }
    const codeSlugs = products.filter((p) => p.head.product_code).map((p) => slugify(p.head.product_code!).slice(0, 150));
    const slugHits = new Map<string, { id: number; createdByVendor: number | null }>();
    for (let i = 0; i < codeSlugs.length; i += 1000) {
      (await this.prisma.product.findMany({ where: { slug: { in: codeSlugs.slice(i, i + 1000) } }, select: { id: true, slug: true, createdByVendor: true } })).forEach((p) => slugHits.set(p.slug, p));
    }
    const ownerOk = (createdByVendor: number | null) => (vendorId ? createdByVendor === vendorId : true);
    for (const p of products) {
      const viaRef = p.externalId && p.source ? refHits.get(`${p.source}|${p.externalId}`) : undefined;
      const skuIds = Array.from(new Set(p.variants.map((v) => skuHits.get(v.sku)).filter(Boolean).map((h) => h!.productId)));
      for (const v of p.variants) { const h = skuHits.get(v.sku); if (h && !ownerOk(h.createdByVendor)) p.errors.push(`Row ${v.n}: SKU ${v.sku} is already used by a product you do not own`); }
      const viaSlug = p.head.product_code ? slugHits.get(slugify(p.head.product_code).slice(0, 150)) : undefined;
      const candidates = Array.from(new Set([viaRef, ...skuIds, !viaRef && !skuIds.length && viaSlug && ownerOk(viaSlug.createdByVendor) ? viaSlug.id : undefined].filter((x): x is number => !!x)));
      if (candidates.length > 1) p.errors.push(`These rows match ${candidates.length} different existing products (#${candidates.join(', #')}); give each product its own SKUs`);
      else if (candidates.length === 1) p.existingId = candidates[0];
      if (!p.existingId) {
        if (!p.name) p.errors.push('Product name is required for a new product');
        p.variants.forEach((v) => { if (v.price === undefined) p.errors.push(`Row ${v.n}: selling price is required for a new item`); });
      }
    }
    // New variants on existing products also need a price.
    const existingIds = products.filter((p) => p.existingId).map((p) => p.existingId!);
    const knownSkus = new Set<string>();
    for (let i = 0; i < existingIds.length; i += 1000) (await this.prisma.productVariant.findMany({ where: { productId: { in: existingIds.slice(i, i + 1000) } }, select: { sku: true } })).forEach((v) => knownSkus.add(v.sku));
    for (const p of products) if (p.existingId) p.variants.forEach((v) => { if (!knownSkus.has(v.sku) && v.price === undefined) p.errors.push(`Row ${v.n}: selling price is required for new size/colour ${v.sku}`); });

    return { headers, ignored, products, failedRows, totalRows: rawRows.length };
  }

  private async categorySummaries(products: PlanProduct[]): Promise<CategorySummary[]> {
    const bySource = new Map<string, PlanProduct[]>();
    products.forEach((p) => bySource.set(p.source || 'any', [...(bySource.get(p.source || 'any') ?? []), p]));
    const out = new Map<string, CategorySummary>();
    for (const [source, list] of bySource) {
      const m = await this.mapper.matcher(source);
      for (const p of list) {
        const id = `${source}|${p.categoryKey}`;
        const prev = out.get(id);
        if (prev) { prev.products++; continue; }
        const r = m.match(p.head.category, p.head.subcategory);
        out.set(id, { key: p.categoryKey, label: p.categoryLabel || '(no category)', source, products: 1, categoryId: r.categoryId, categoryPath: r.categoryId ? m.pathName(r.categoryId) : null, kind: r.kind, note: r.note });
      }
    }
    return Array.from(out.values()).sort((a, b) => (a.categoryId ? 1 : 0) - (b.categoryId ? 1 : 0) || b.products - a.products);
  }

  // ───────── step 1: validate + preview (no product is written) ─────────

  async validate(jobId: number): Promise<void> {
    const job = await this.prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    if (job.status !== 'validating') return;
    try {
      const { headers, ignored, products, failedRows, totalRows } = await this.plan(job);
      const categories = await this.categorySummaries(products);
      const ok = products.filter((p) => !p.errors.length);
      const opts = (job.options ?? {}) as ImportOptions;
      const errs = products.filter((p) => p.errors.length).flatMap((p) => p.errors.map((e) => ({ product: p.name || p.key, error: e }))).slice(0, 1000);
      const preview = {
        summary: {
          rows: totalRows, products: products.length, variants: products.reduce((s, p) => s + p.variants.length, 0),
          create: ok.filter((p) => !p.existingId).length, update: ok.filter((p) => p.existingId).length,
          skip: opts.updateExisting === false ? ok.filter((p) => p.existingId).length : 0,
          invalid: products.filter((p) => p.errors.length).length + failedRows.length, images: products.reduce((s, p) => s + p.images.length + p.variants.filter((v) => v.image).length, 0),
          warnings: products.reduce((s, p) => s + p.warnings.length, 0), unmappedCategories: categories.filter((c) => !c.categoryId && c.key).length,
        },
        recognised: headers.filter((h) => !ignored.includes(h)).map((h) => ({ column: h, field: HEADER_TO_FIELD.get(normHeader(h)) })),
        ignored,
        categories,
        sample: products.slice(0, 50).map((p) => ({
          name: p.name || (p.existingId ? `(existing #${p.existingId})` : ''), action: p.errors.length ? 'error' : p.existingId ? (opts.updateExisting === false ? 'skip' : 'update') : 'create', existingId: p.existingId,
          category: p.categoryLabel, categoryKey: `${p.source || 'any'}|${p.categoryKey}`, images: p.images.slice(0, 6), imageCount: p.images.length,
          variants: p.variants.map((v) => ({ sku: v.sku, size: v.size, color: v.color, mrp: v.mrp, price: v.price, cost: v.cost, stock: v.stock, image: v.image })),
          gst: p.head.gst_rate, hsn: p.head.hsn_code, weightKg: p.head.weight_kg, status: p.status ?? opts.defaultStatus, seoTitle: p.head.seo_title, focusKeywords: p.head.focus_keywords,
          errors: p.errors, warnings: p.warnings.slice(0, 10),
        })),
        errors: [...failedRows.map((f) => ({ product: `Row ${f.row}`, error: f.error })), ...errs],
        warnings: products.flatMap((p) => p.warnings.map((w) => ({ product: p.name || p.key, warning: w }))).slice(0, 500),
        // Fields read by the admin Product Import page.
        totalRows, toCreate: ok.filter((p) => !p.existingId).length, toUpdate: opts.updateExisting === false ? 0 : ok.filter((p) => p.existingId).length,
        errorCount: products.filter((p) => p.errors.length).length + failedRows.length,
        unmappedCategories: categories.filter((c) => !c.categoryId && c.key).map((c) => ({ raw: c.label, key: `${c.source}|${c.key}`, count: c.products, note: c.note })),
        products: products.slice(0, 200).map((p) => {
          const cat = categories.find((c) => c.source === (p.source || 'any') && c.key === p.categoryKey);
          const prices = p.variants.map((v) => v.price).filter((x): x is number => x !== undefined);
          return {
            key: p.key, name: p.name || (p.existingId ? `(existing #${p.existingId})` : ''), handle: p.head.product_code ?? null, supplierProductId: p.externalId,
            action: p.errors.length ? 'error' : p.existingId ? (opts.updateExisting === false ? 'skip' : 'update') : 'create',
            matchedBy: p.existingId ? (p.externalId ? 'supplier id / SKU' : 'SKU') : null,
            categoryStatus: !p.categoryKey ? 'none' : cat?.categoryId ? 'mapped' : 'unmapped',
            mappedCategoryName: cat?.categoryPath ? (cat.kind === 'similar' || cat.kind === 'parent' ? `${cat.categoryPath} (guessed)` : cat.categoryPath) : null,
            rawCategory: p.categoryLabel, variantCount: p.variants.length, skus: p.variants.map((v) => v.sku),
            colours: Array.from(new Set(p.variants.map((v) => v.color).filter(Boolean))), sizes: Array.from(new Set(p.variants.map((v) => v.size).filter(Boolean))),
            imagesCount: p.images.length + p.variants.filter((v) => v.image && !p.images.includes(v.image)).length,
            priceRange: { min: prices.length ? Math.min(...prices) : 0, max: prices.length ? Math.max(...prices) : 0 },
            errors: p.errors, warnings: p.warnings.slice(0, 10),
          };
        }),
      };
      await this.prisma.importJob.update({ where: { id: jobId }, data: {
        status: 'preview', preview: preview as unknown as Prisma.InputJsonValue, columns: headers as Prisma.InputJsonValue, totalRows, totalProducts: products.length,
        warnings: preview.summary.warnings } });
      if (opts.autoCommit) await this.commit(jobId, {});
    } catch (e) {
      this.log.warn(`import ${jobId} validation failed: ${(e as Error).message}`);
      await this.prisma.importJob.update({ where: { id: jobId }, data: { status: 'failed', errors: [{ row: 0, error: (e as Error).message }], finishedAt: new Date() } });
    }
  }

  // ───────── step 2: import ─────────

  async process(jobId: number): Promise<void> {
    const claimed = await this.prisma.importJob.updateMany({ where: { id: jobId, status: 'queued' }, data: { status: 'running', processed: 0, updated: 0, failed: 0 } });
    if (!claimed.count) return;
    const job = await this.prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    if (!job.startedAt) await this.prisma.importJob.update({ where: { id: jobId }, data: { startedAt: new Date() } });
    const opts = (job.options ?? {}) as ImportOptions & { categoryDecisions?: Record<string, number | null>; heartbeatAt?: number };
    const errors: Array<{ row: number; product?: string; error: string }> = [];
    const warnings: Array<{ product: string; warning: string }> = [];
    // After a restart, products created before it stay in the list (for rollback) and are now matched as updates.
    const createdIds: number[] = ((job.createdIds ?? []) as number[]).filter(Number.isInteger);
    let created = createdIds.length; let updated = 0; let skipped = 0; let processed = 0; let lastSave = Date.now();
    let failedRows: FailedRow[] = [];
    try {
      // Re-read and re-check the file: products may have changed since the preview.
      const planned = await this.plan(job);
      failedRows = planned.failedRows;
      failedRows.forEach((f) => errors.push({ row: f.row, error: f.error }));
      const matchers = new Map<string, Awaited<ReturnType<CategoryMapperService['matcher']>>>();
      const seller = job.ownerType === 'vendor' ? { type: 'VENDOR' as const, vendorId: job.ownerId! } : { type: 'FIRST_PARTY' as const };
      const supplierId = typeof opts.stockOwner === 'number' ? opts.stockOwner : null;
      const brandCache = new Map<string, number>();

      for (const p of planned.products) {
        const label = p.name || p.key;
        try {
          if (p.errors.length) throw new Error(p.errors.join('; '));
          if (p.existingId && opts.updateExisting === false) { skipped++; continue; }
          // Category: the decision taken in the preview, else automatic matching. Never creates categories.
          const src = p.source || 'any';
          if (!matchers.has(src)) matchers.set(src, await this.mapper.matcher(src));
          const decided = opts.categoryDecisions?.[`${src}|${p.categoryKey}`];
          const auto = matchers.get(src)!.match(p.head.category, p.head.subcategory);
          const categoryId = decided !== undefined ? decided : auto.categoryId;
          const id = await this.saveProduct(p, { categoryId, seller, supplierId, opts, brandCache, warn: (w) => warnings.push({ product: label, warning: w }), actorId: job.ownerType === 'admin' ? job.ownerId ?? undefined : undefined });
          if (p.existingId) { if (!createdIds.includes(id)) updated++; } else { created++; createdIds.push(id); }
        } catch (e) {
          const msg = (e as Error).message;
          errors.push({ row: p.rows[0].n, product: label, error: msg });
          p.rows.forEach((r) => failedRows.push({ row: r.n, error: msg, data: r.raw }));
        }
        processed += p.rows.length;
        if (Date.now() - lastSave > 1000) {
          lastSave = Date.now();
          await this.prisma.importJob.update({ where: { id: jobId }, data: { processed, created, updated, failed: failedRows.length, createdIds: createdIds as Prisma.InputJsonValue,
            options: { ...opts, heartbeatAt: lastSave } as Prisma.InputJsonValue } });
        }
      }
      await this.prisma.importJob.update({ where: { id: jobId }, data: {
        status: 'completed', processed: planned.totalRows, created, updated, failed: failedRows.length, warnings: warnings.length,
        errors: errors.slice(0, 1000) as Prisma.InputJsonValue,
        preview: { ...((job.preview as Record<string, unknown>) ?? {}), importWarnings: warnings.slice(0, 500), skipped } as Prisma.InputJsonValue,
        failedRows: failedRows.slice(0, MAX_ROWS) as unknown as Prisma.InputJsonValue, createdIds: createdIds as Prisma.InputJsonValue, finishedAt: new Date() } });
    } catch (e) {
      this.log.error(`import ${jobId} failed: ${(e as Error).message}`);
      await this.prisma.importJob.update({ where: { id: jobId }, data: {
        status: 'failed', created, updated, processed, failed: failedRows.length,
        errors: [{ row: 0, error: (e as Error).message }, ...errors].slice(0, 1000) as Prisma.InputJsonValue,
        failedRows: failedRows as unknown as Prisma.InputJsonValue, createdIds: createdIds as Prisma.InputJsonValue, finishedAt: new Date() } });
    }
  }

  /** Writes one product. Existing values are kept wherever the file leaves a cell empty. */
  private async saveProduct(p: PlanProduct, ctx: {
    categoryId: number | null; seller: { type: 'FIRST_PARTY' } | { type: 'VENDOR'; vendorId: number }; supplierId: number | null; opts: ImportOptions;
    brandCache: Map<string, number>; warn: (w: string) => void; actorId?: number;
  }): Promise<number> {
    const { head } = p;
    const existing = p.existingId ? await this.prisma.product.findUnique({ where: { id: p.existingId }, include: {
      variants: { include: { offers: { where: ctx.seller.type === 'VENDOR' ? { sellerType: SellerType.VENDOR, vendorId: ctx.seller.vendorId } : { sellerType: SellerType.FIRST_PARTY } } } } } }) : null;
    if (p.existingId && !existing) throw new Error(`Product #${p.existingId} was deleted after the preview; upload again`);

    // Images: copy into our storage when asked; keep the original link if a download fails.
    const resolve = async (urls: string[]): Promise<string[]> => {
      if (!ctx.opts.downloadImages) return urls;
      const out: string[] = [];
      for (let i = 0; i < urls.length; i += 4) {
        const part = await Promise.all(urls.slice(i, i + 4).map(async (u) => {
          if (!/^https?:\/\//i.test(u)) return u;
          try { return await this.images.fetch(u); } catch (e) { ctx.warn(`Image ${u.slice(0, 80)} kept as a link: ${(e as Error).message}`); return u; }
        }));
        out.push(...part);
      }
      return out;
    };
    const productImgs = await resolve(p.images);
    const variantImgUrls = Array.from(new Set(p.variants.flatMap((v) => [v.image, ...v.images]).filter((x): x is string => !!x)));
    const vMap = new Map<string, string>();
    const resolvedV = await resolve(variantImgUrls.filter((u) => !p.images.includes(u)));
    variantImgUrls.filter((u) => !p.images.includes(u)).forEach((u, i) => vMap.set(u, resolvedV[i]));
    p.images.forEach((u, i) => vMap.set(u, productImgs[i]));

    let brandId: number | null | undefined;
    if (head.brand) {
      const bk = slugify(head.brand);
      if (!ctx.brandCache.has(bk)) ctx.brandCache.set(bk, (await this.prisma.brand.upsert({ where: { slug: bk }, update: {}, create: { name: head.brand.slice(0, 100), slug: bk } })).id);
      brandId = ctx.brandCache.get(bk);
    }
    const attrs: Record<string, unknown> = { ...((existing?.attributes as Record<string, unknown>) ?? {}) };
    (['fabric', 'occasion', 'pattern'] as const).forEach((a) => { if (head[a]) attrs[a] = head[a]; });
    const seo: Record<string, unknown> = { ...((existing?.seo as Record<string, unknown>) ?? {}) };
    if (head.seo_title) seo.seoTitle = head.seo_title.slice(0, 255);
    if (head.meta_description) seo.metaDescription = head.meta_description.slice(0, 500);
    if (head.focus_keywords) {
      const kws = head.focus_keywords.split(/[,;|]/).map((k) => k.trim()).filter(Boolean);
      seo.focusKeyword = kws[0]; if (kws.length > 1) seo.secondaryKeywords = kws.slice(1).join(', ');
    }

    // Status: the file's value, else keep the current one, else the default. No category -> hidden as draft.
    let status: ProductStatus = p.status ?? (existing?.status ?? ctx.opts.defaultStatus ?? 'ACTIVE');
    const categoryId = ctx.categoryId ?? existing?.categoryId ?? null;
    if (!categoryId && status === 'ACTIVE') { status = 'DRAFT'; ctx.warn('No matching category, so the product was saved as Draft (hidden). Choose a category and activate it.'); }

    const num = (v?: string) => (v === undefined || v === '' ? undefined : Number(v));
    const byS = new Map((existing?.variants ?? []).map((v) => [v.sku, v]));
    const variants: VariantInput[] = p.variants.map((v) => {
      const old = byS.get(v.sku);
      const img = v.image ? vMap.get(v.image) ?? v.image : old?.image ?? null;
      const imgs = v.images.length ? v.images.map((u) => vMap.get(u) ?? u) : ((old?.images as string[] | null) ?? []);
      return { sku: v.sku, size: v.size ?? old?.size ?? null, color: v.color ?? old?.color ?? null, image: img, images: imgs, barcode: v.barcode ?? old?.barcode ?? null, isActive: true };
    });
    const supplierStock = ctx.supplierId !== null && ctx.seller.type === 'FIRST_PARTY';
    const offers: OfferInput[] = supplierStock ? [] : p.variants.flatMap((v) => {
      const old = byS.get(v.sku)?.offers[0];
      const price = v.price ?? (old ? Number(old.price) : undefined);
      if (price === undefined) return [];
      const mrp = Math.max(v.mrp ?? (old ? Number(old.mrp) : price), price);
      return [{ variantSku: v.sku, mrp, price, costPrice: v.cost !== undefined ? v.cost : old?.costPrice !== undefined && old?.costPrice !== null ? Number(old.costPrice) : null, stock: v.stock, isActive: old?.isActive ?? true }];
    });

    const productId = await this.catalog.upsertProduct({
      id: existing?.id, name: head.name || existing?.name || p.key, slug: existing ? existing.slug : slugify(head.product_code || head.name || p.key).slice(0, 150),
      categoryId, brandId: brandId !== undefined ? brandId : existing?.brandId ?? null,
      description: head.description ?? existing?.description ?? null, highlights: head.highlights ?? existing?.highlights ?? null, tags: head.tags ?? existing?.tags ?? null,
      specifications: existing?.specifications ?? undefined, attributes: Object.keys(attrs).length ? attrs : undefined,
      image: productImgs[0] ?? existing?.image ?? null, images: productImgs.length ? productImgs.slice(1) : ((existing?.images as string[] | null) ?? []),
      status, isFeatured: existing?.isFeatured ?? false, sortOrder: existing?.sortOrder ?? null,
      hsnCode: head.hsn_code ? head.hsn_code.replace(/\s/g, '') : existing?.hsnCode ?? null,
      gstRate: num(head.gst_rate) ?? (existing?.gstRate !== null && existing?.gstRate !== undefined ? Number(existing.gstRate) : null),
      weightKg: num(head.weight_kg) ?? (existing?.weightKg != null ? Number(existing.weightKg) : null),
      lengthCm: num(head.length_cm) ?? (existing?.lengthCm != null ? Number(existing.lengthCm) : null),
      widthCm: num(head.width_cm) ?? (existing?.widthCm != null ? Number(existing.widthCm) : null),
      heightCm: num(head.height_cm) ?? (existing?.heightCm != null ? Number(existing.heightCm) : null),
      isFreeShipping: existing?.isFreeShipping ?? false, seo: Object.keys(seo).length ? seo : undefined,
      variants, offers,
    }, ctx.seller, ctx.actorId);

    // Supplier-owned stock: SUPPLIER offers, kept up to date by supplier sync, separate from our manual stock.
    if (supplierStock) {
      await this.prisma.$transaction(async (tx) => {
        for (const v of p.variants) {
          const pv = await tx.productVariant.findUnique({ where: { sku: v.sku } });
          if (!pv) continue;
          const old = await tx.offer.findFirst({ where: { variantId: pv.id, sellerType: SellerType.SUPPLIER, supplierId: ctx.supplierId!, vendorId: null } });
          const price = v.price ?? (old ? Number(old.price) : undefined);
          if (price === undefined) continue;
          const data = { mrp: Math.max(v.mrp ?? (old ? Number(old.mrp) : price), price), price, costPrice: v.cost ?? (old?.costPrice != null ? Number(old.costPrice) : null), isActive: true, approvalStatus: 'approved' };
          const offer = old ? await tx.offer.update({ where: { id: old.id }, data })
            : await tx.offer.create({ data: { ...data, productId, variantId: pv.id, sellerType: SellerType.SUPPLIER, supplierId: ctx.supplierId!, sellerSku: v.sku, priority: 30, handlingDays: 3 } });
          if (v.stock !== undefined) await this.inventory.setQuantity(tx, offer.id, v.stock, 'supplier_import');
        }
      });
      await this.catalog.refreshProduct(productId);
    }
    if (p.externalId && p.source) {
      await this.prisma.productExternalRef.upsert({ where: { source_externalId: { source: p.source, externalId: p.externalId } }, create: { source: p.source, externalId: p.externalId, productId }, update: { productId } });
    }
    return productId;
  }
}
