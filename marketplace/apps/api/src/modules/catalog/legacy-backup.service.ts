import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { Prisma, ProductStatus, SellerType } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { StorageService } from '../../common/infra/storage.service';
import { InventoryService } from './inventory.service';
import { CatalogService } from './catalog.service';
import { slugify } from '../../common/util';
import { cleanHtml } from '../../common/html';
import { CategoryMapperService } from './category-mapper.service';

interface ParsedSqlDump {
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  variants: Array<Record<string, unknown>>;
  images: Array<Record<string, unknown>>;
  ordersCount: number;
}

/**
 * Parses MySQL INSERT statements from a legacy CodeIgniter .sql backup file
 * without executing any SQL against any database. Preserves legacy product IDs,
 * variant IDs (`legacyId`), and order relationships.
 */
@Injectable()
export class LegacyBackupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly inventory: InventoryService,
    private readonly catalog: CatalogService,
    private readonly mapper: CategoryMapperService,
  ) {}

  async previewSqlFile(
    file: { buffer: Buffer; originalname: string; size: number },
    owner: { type: 'admin' | 'vendor'; id: number },
  ) {
    if (!file.originalname.toLowerCase().endsWith('.sql')) {
      throw new BadRequestException('Upload a .sql database backup file.');
    }
    if (file.size > 50 * 1024 * 1024) {
      throw new BadRequestException('Backup file exceeds 50 MB limit.');
    }

    // Database backups hold customer data: written to private storage, never under the public /media folder.
    const filename = `imports/legacy_${Date.now()}_${randomBytes(6).toString('hex')}.sql`;
    const full = this.storage.pathFor(filename)!;
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, file.buffer);

    const parsed = this.parseSqlDump(file.buffer.toString('utf8'));
    const existingIds = new Set(
      (
        await this.prisma.product.findMany({
          where: { id: { in: parsed.products.map((p) => Number(p.id)).filter((n) => n > 0) } },
          select: { id: true },
        })
      ).map((p) => p.id),
    );

    const sample = parsed.products.slice(0, 50).map((p) => {
      const id = Number(p.id) || 0;
      const name = String(p.name ?? p.title ?? `Product #${id}`);
      const sku = String(p.sku ?? `MM-${id}`).toUpperCase();
      return {
        id,
        name,
        sku,
        price: Number(p.offer_price) > 0 ? Number(p.offer_price) : Number(p.price ?? p.selling_price ?? 0),
        mrp: Number(p.mrp ?? p.price ?? 0),
        exists: existingIds.has(id),
      };
    });

    const preview = {
      totalCategories: parsed.categories.length,
      totalProducts: parsed.products.length,
      totalVariants: parsed.variants.length,
      totalImages: parsed.images.length,
      ordersInBackup: parsed.ordersCount,
      existingConflicts: existingIds.size,
      newProducts: parsed.products.length - existingIds.size,
      sample,
    };

    const job = await this.prisma.importJob.create({
      data: {
        kind: 'products',
        ownerType: owner.type,
        ownerId: owner.id,
        filename,
        originalName: file.originalname,
        source: 'legacy_backup',
        status: 'preview',
        preview: preview as unknown as Prisma.InputJsonValue,
        totalRows: parsed.products.length,
        totalProducts: parsed.products.length,
      },
    });

    return { ...job, preview };
  }

  async commitSqlBackup(jobId: number, opts: { overwriteExisting?: boolean } = {}) {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId } });
    if (!job || job.source !== 'legacy_backup') throw new NotFoundException('Legacy backup job not found.');
    if (job.status !== 'preview') {
      throw new BadRequestException(`Job #${jobId} is in "${job.status}" state.`);
    }

    await this.prisma.importJob.update({
      where: { id: jobId },
      data: { status: 'running', startedAt: new Date(), committedAt: new Date() },
    });

    const sqlText = await fs.readFile(this.storage.pathFor(job.filename!) ?? '', 'utf8');
    const parsed = this.parseSqlDump(sqlText);

    // Old category ids mean nothing in the new database, so categories are matched by NAME (and saved mappings).
    const matcher = await this.mapper.matcher('legacy');
    const legacyCatNameById = new Map<number, string>(
      parsed.categories.map((c) => [Number(c.id), String(c.name ?? '')]),
    );

    const variantsByProduct = new Map<number, Array<Record<string, unknown>>>();
    for (const v of parsed.variants) {
      const pid = Number(v.product_id);
      if (!pid) continue;
      variantsByProduct.set(pid, [...(variantsByProduct.get(pid) ?? []), v]);
    }

    const imagesByProduct = new Map<number, string[]>();
    for (const img of parsed.images) {
      const pid = Number(img.product_id);
      const url = String(img.image ?? img.url ?? img.path ?? '').trim();
      if (!pid || !url) continue;
      imagesByProduct.set(pid, [...(imagesByProduct.get(pid) ?? []), url]);
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: Array<{ row: number; error: string }> = [];
    const createdIds: number[] = [];

    for (let idx = 0; idx < parsed.products.length; idx++) {
      const p = parsed.products[idx];
      const pid = Number(p.id);
      const name = String(p.name ?? p.title ?? '').trim();
      if (!pid || !name) {
        errors.push({ row: idx + 1, error: 'Missing legacy product id or name' });
        continue;
      }

      try {
        const existing = await this.prisma.product.findUnique({ where: { id: pid }, select: { id: true, slug: true, variants: { select: { sku: true, legacyId: true } } } });
        if (existing && !opts.overwriteExisting) {
          skipped++;
          continue;
        }
        if (existing) {
          // Validation before overwriting: the product with this id must be the same item from the old site.
          const legacySkus = new Set([String(p.sku ?? '').toUpperCase(), ...(variantsByProduct.get(pid) ?? []).map((v) => String(v.sku ?? '').toUpperCase())].filter(Boolean));
          const legacyVarIds = new Set((variantsByProduct.get(pid) ?? []).map((v) => Number(v.id)).filter(Boolean));
          const same = existing.slug === slugify(String(p.slug || name)) || existing.variants.some((v) => legacySkus.has(v.sku) || (v.legacyId !== null && legacyVarIds.has(v.legacyId)));
          if (!same) throw new Error(`id ${pid} is already used by a different product (${existing.slug}); not overwritten`);
        }

        const legacyCatId = Number(p.category_id ?? 0);
        const legacyCatName = legacyCatNameById.get(legacyCatId) ?? String(p.category ?? p.category_name ?? '');
        const categoryId: number | null = legacyCatName ? matcher.match(legacyCatName).categoryId : null;

        const listOf = (v: unknown): string[] => { if (!v) return []; const t = String(v).trim(); try { const j = JSON.parse(t); if (Array.isArray(j)) return j.map(String); } catch { /* not JSON */ } return t.split(',').map((x) => x.trim()); };
        const pImgs = [...(imagesByProduct.get(pid) ?? []), ...listOf(p.additional_images), ...listOf(p.images)].filter(Boolean);
        const primaryImg = p.image ? String(p.image).trim() : pImgs[0] ?? null;
        const gallery = [...new Set([...(primaryImg ? [] : []), ...pImgs])].filter((u) => u && u !== primaryImg);

        const baseSlug = await this.catalog.uniqueSlug(String(p.slug || name), existing ? pid : undefined);
        const statusStr = String(p.is_active) === '0' ? 'INACTIVE' : String(p.status ?? 'ACTIVE').toUpperCase();
        const status = Object.values(ProductStatus).includes(statusStr as ProductStatus)
          ? (statusStr as ProductStatus)
          : statusStr === 'INACTIVE' || statusStr === '0'
            ? ProductStatus.INACTIVE
            : ProductStatus.ACTIVE;

        const seo =
          p.seo_title || p.meta_description || p.focus_keyword
            ? {
                ...(p.seo_title ? { seoTitle: String(p.seo_title) } : {}),
                ...(p.meta_description ? { metaDescription: String(p.meta_description) } : {}),
                ...(p.focus_keyword ? { focusKeyword: String(p.focus_keyword) } : {}),
              }
            : undefined;

        await this.prisma.$transaction(async (tx) => {
          const data: Prisma.ProductUncheckedCreateInput = {
            id: pid,
            name,
            slug: baseSlug,
            categoryId,
            description: p.description ? cleanHtml(String(p.description)) : null,
            highlights: p.highlights ? cleanHtml(String(p.highlights)) : null,
            tags: p.tags ? String(p.tags) : null,
            image: primaryImg,
            images: gallery as Prisma.InputJsonValue,
            status,
            hsnCode: p.hsn_code ? String(p.hsn_code) : null,
            gstRate: p.gst_rate !== undefined && p.gst_rate !== null && p.gst_rate !== '' ? Number(p.gst_rate) : null,
            weightKg: p.weight_kg !== undefined && p.weight_kg !== null && p.weight_kg !== '' ? Number(p.weight_kg) : null,
            seo: (seo ?? undefined) as Prisma.InputJsonValue,
          };

          if (existing) {
            const { id: _id, ...rest } = data;
            await tx.product.update({ where: { id: pid }, data: rest });
          } else {
            await tx.product.create({ data });
          }

          const pVars = variantsByProduct.get(pid) ?? [];
          const varsToWrite = pVars.length
            ? pVars
            : [
                {
                  id: null,
                  sku: p.sku || `MM-${pid}`,
                  size: p.size ?? null,
                  color: p.color ?? null,
                  price: p.price ?? p.selling_price ?? 0,
                  mrp: p.mrp ?? p.price ?? 0,
                  cost_price: p.cost_price ?? p.purchase_price ?? null,
                  stock: p.stock ?? p.quantity ?? 0,
                },
              ];

          for (const v of varsToWrite) {
            const sku = String(v.sku || `MM-${pid}-${v.id ?? 'DEFAULT'}`).toUpperCase();
            const legacyVarId = v.id ? Number(v.id) : null;
            const pv = await tx.productVariant.upsert({
              where: { sku },
              create: {
                productId: pid,
                sku,
                size: v.size ? String(v.size) : null,
                color: v.color ? String(v.color) : null,
                legacyId: legacyVarId,
                isDefault: !v.size && !v.color,
              },
              update: {
                size: v.size ? String(v.size) : null,
                color: v.color ? String(v.color) : null,
                ...(legacyVarId ? { legacyId: legacyVarId } : {}),
              },
            });

            // Old site columns: products.price is the MRP and products.offer_price the selling price.
            const offer = Number(v.offer_price ?? p.offer_price ?? 0);
            const listed = Number(v.price ?? p.price ?? 0);
            const price = Math.max(0, offer > 0 ? offer : listed);
            const mrp = Math.max(price, Number(v.mrp ?? p.mrp ?? (offer > 0 ? listed : price)) || price);
            const costPrice = v.cost_price !== undefined && v.cost_price !== null ? Number(v.cost_price) : null;
            const stock = Math.max(0, Math.floor(Number(v.stock ?? v.quantity ?? p.stock ?? 0)));

            if (price > 0) {
              const existingOffer = await tx.offer.findFirst({
                where: { variantId: pv.id, sellerType: SellerType.FIRST_PARTY, vendorId: null, supplierId: null },
              });
              const offer = existingOffer
                ? await tx.offer.update({ where: { id: existingOffer.id }, data: { mrp, price, costPrice } })
                : await tx.offer.create({
                    data: {
                      productId: pid,
                      variantId: pv.id,
                      sellerType: SellerType.FIRST_PARTY,
                      mrp,
                      price,
                      costPrice,
                      priority: 10,
                      approvalStatus: 'approved',
                    },
                  });
              await this.inventory.setQuantity(tx, offer.id, stock, 'legacy_backup_import');
            }
          }
        });

        await this.catalog.refreshProduct(pid);
        if (existing) updated++;
        else {
          created++;
          createdIds.push(pid);
        }
      } catch (e) {
        errors.push({ row: idx + 1, error: `Product #${pid}: ${(e as Error).message}` });
      }
    }

    return this.prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: 'completed',
        processed: parsed.products.length,
        created,
        updated,
        failed: errors.length,
        warnings: skipped,
        errors: errors.slice(0, 500) as Prisma.InputJsonValue,
        createdIds: createdIds as Prisma.InputJsonValue,
        finishedAt: new Date(),
      },
    });
  }

  /** Pure-JS parser for MySQL INSERT statements in .sql dumps. Never executes SQL. */
  parseSqlDump(sql: string): ParsedSqlDump {
    const out: ParsedSqlDump = { categories: [], products: [], variants: [], images: [], ordersCount: 0 };
    // mysqldump writes "INSERT INTO \`t\` VALUES (...)" without column names; take the order from CREATE TABLE.
    const tableCols = new Map<string, string[]>();
    const headRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([a-zA-Z0-9_]+)`?\s*\(/gi;
    let cm: RegExpExecArray | null;
    while ((cm = headRe.exec(sql)) !== null) {
      // Walk to the bracket that closes the column list (column types contain brackets too).
      let depth = 1; let i = headRe.lastIndex;
      for (; i < sql.length && depth > 0; i++) { if (sql[i] === '(') depth++; else if (sql[i] === ')') depth--; }
      const body = sql.slice(headRe.lastIndex, i - 1);
      const cols = body.split(/\r?\n/).map((l) => l.trim().match(/^`([^`]+)`\s+[a-z]/i)?.[1]).filter((x): x is string => !!x).map((x) => x.toLowerCase());
      if (cols.length) tableCols.set(cm[1].toLowerCase(), cols);
    }
    const insertRe = /INSERT\s+(?:IGNORE\s+)?INTO\s+`?([a-zA-Z0-9_]+)`?\s*(?:\(([^)]+)\))?\s*VALUES\s*([\s\S]*?);(?=\s*(?:--|\/\*|\r?\n|$|INSERT|CREATE|LOCK|UNLOCK))/gi;
    let match: RegExpExecArray | null;
    while ((match = insertRe.exec(sql)) !== null) {
      const table = match[1].toLowerCase();
      const cols = match[2]
        ? match[2].split(',').map((c) => c.trim().replace(/`/g, '').toLowerCase())
        : tableCols.get(table) ?? null;
      const tuples = this.splitTuples(match[3]);
      if (table === 'orders') {
        out.ordersCount += tuples.length;
        continue;
      }
      if (!['categories', 'products', 'product_variants', 'product_images'].includes(table)) continue;
      for (const tuple of tuples) {
        const vals = this.splitValues(tuple);
        const rec: Record<string, unknown> = {};
        if (cols) {
          cols.forEach((c, i) => {
            rec[c] = vals[i] ?? null;
          });
        } else {
          vals.forEach((v, i) => {
            rec[`col_${i}`] = v;
          });
          if (rec.col_0 !== undefined) rec.id = rec.col_0;
          if (rec.col_1 !== undefined) rec.name = rec.col_1;
        }
        if (table === 'categories') out.categories.push(rec);
        else if (table === 'products') out.products.push(rec);
        else if (table === 'product_variants') out.variants.push(rec);
        else if (table === 'product_images') out.images.push(rec);
      }
    }
    return out;
  }

  private splitTuples(valuesBlock: string): string[] {
    const tuples: string[] = [];
    let depth = 0;
    let inStr = false;
    let esc = false;
    let start = -1;
    for (let i = 0; i < valuesBlock.length; i++) {
      const ch = valuesBlock[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\' && inStr) {
        esc = true;
        continue;
      }
      if (ch === "'") {
        inStr = !inStr;
        continue;
      }
      if (inStr) continue;
      if (ch === '(') {
        if (depth === 0) start = i + 1;
        depth++;
      } else if (ch === ')') {
        depth--;
        if (depth === 0 && start >= 0) {
          tuples.push(valuesBlock.slice(start, i));
          start = -1;
        }
      }
    }
    return tuples;
  }

  private splitValues(tuple: string): Array<string | number | null> {
    const vals: Array<string | number | null> = [];
    let cur = '';
    let inStr = false;
    let wasStr = false;
    let esc = false;
    for (let i = 0; i < tuple.length; i++) {
      const ch = tuple[i];
      if (esc) {
        cur += ch === 'n' ? '\n' : ch === 'r' ? '\r' : ch === 't' ? '\t' : ch;
        esc = false;
        continue;
      }
      if (ch === '\\' && inStr) {
        esc = true;
        continue;
      }
      if (ch === "'") {
        if (inStr && tuple[i + 1] === "'") {
          cur += "'";
          i++;
          continue;
        }
        inStr = !inStr;
        if (inStr) wasStr = true;
        continue;
      }
      if (!inStr && ch === ',') {
        vals.push(this.coerceVal(cur, wasStr));
        cur = '';
        wasStr = false;
        continue;
      }
      cur += ch;
    }
    vals.push(this.coerceVal(cur, wasStr));
    return vals;
  }

  private coerceVal(raw: string, wasStr: boolean): string | number | null {
    if (wasStr) return raw;
    const t = raw.trim();
    if (!t || t.toUpperCase() === 'NULL') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : t;
  }
}
