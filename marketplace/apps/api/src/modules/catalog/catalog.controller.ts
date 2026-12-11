import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, Res, UploadedFile, UseInterceptors, NotFoundException, BadRequestException } from '@nestjs/common';
import { SeoService } from '../seo/seo.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { Admin, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { IMAGE_TYPES, StorageService } from '../../common/infra/storage.service';
import { SearchService } from '../search/search.service';
import { CatalogService } from './catalog.service';
import { ImportService } from './import.service';
import { InventoryService } from './inventory.service';
import { LegacyBackupService } from './legacy-backup.service';
import { pageParams, slugify, toPage } from '../../common/util';
import { StoreContext } from '../stores/store-context';

const csvList = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

@Controller('catalog')
export class PublicCatalogController {
  constructor(private readonly catalog: CatalogService, private readonly search: SearchService, private readonly prisma: PrismaService, private readonly storage: StorageService,
    private readonly seo: SeoService) {}

  @Get('categories')
  categories(@StoreContext() storeId: number | null, @Query('nav') nav?: string) {
    return this.catalog.categoryTree(storeId, nav === '1');
  }

  @Get('categories/:slug')
  async category(@Param('slug') slug: string) {
    const c = await this.prisma.category.findFirst({ where: { slug, status: 'Active' },
      select: { id: true, name: true, slug: true, description: true, image: true, seo: true, parent: { select: { name: true, slug: true } },
        children: { where: { status: 'Active' }, select: { name: true, slug: true }, orderBy: { sortOrder: 'asc' } } } });
    if (!c) throw new NotFoundException('Category not found');
    return c;
  }

  @Get('products')
  products(@StoreContext() storeId: number | null, @Query() q: Record<string, string>) {
    return this.search.search({
      q: q.q, category: q.category, brand: q.brand, sizes: csvList(q.sizes), colors: csvList(q.colors),
      minPrice: q.minPrice ? Number(q.minPrice) : undefined, maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
      inStock: q.inStock === '1', supplier: q.supplier, vendor: q.vendor, sellerType: q.sellerType as any,
      sort: q.sort as any, page: Number(q.page) || 1, pageSize: Number(q.pageSize) || 24, storeId,
    });
  }

  @Get('suggest')
  suggest(@Query('q') q = '') { return this.search.suggest(q); }

  @Get('products/:slug')
  product(@Param('slug') slug: string, @StoreContext() storeId: number | null) { return this.catalog.productDetail(slug, storeId); }

  @Get('products/:id/related')
  related(@Param('id', ParseIntPipe) id: number) { return this.catalog.related(id); }

  @Get('recently-viewed')
  async recent(@Query('ids') ids = '') {
    const list = ids.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 20);
    if (!list.length) return [];
    const rows = await this.prisma.product.findMany({ where: { id: { in: list }, status: ProductStatus.ACTIVE },
      select: { id: true, name: true, slug: true, image: true, priceFrom: true, mrpFrom: true, category: { select: { slug: true } } } });
    const ordered = list.map((id) => rows.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => !!r);
    return this.seo.withUrls(ordered.map((r) => ({ ...r, image: this.storage.url(r.image), priceFrom: Number(r.priceFrom ?? 0), mrpFrom: Number(r.mrpFrom ?? 0) })));
  }

  @Get('attribute-options')
  options() { return this.prisma.attributeOption.findMany({ orderBy: [{ type: 'asc' }, { sortOrder: 'asc' }] }); }

  @Get('brands')
  brands() { return this.prisma.brand.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }); }
}

@Controller('admin/catalog')
export class AdminCatalogController {
  constructor(private readonly catalog: CatalogService, private readonly prisma: PrismaService, private readonly audit: AuditService,
    private readonly imports: ImportService, private readonly storage: StorageService, private readonly search: SearchService,
    private readonly inventory: InventoryService, private readonly legacyBackup: LegacyBackupService) {}

  @Get('products') @Admin('catalog.read')
  async list(@Query() q: Record<string, string>) {
    const { page, pageSize } = pageParams(q);
    const r = await this.catalog.adminList({ q: q.q, status: q.status, categoryId: q.categoryId ? Number(q.categoryId) : undefined,
      vendorId: q.vendorId ? Number(q.vendorId) : undefined, page, pageSize });
    return toPage(r.items, r.total, page, pageSize);
  }

  @Get('products/:id') @Admin('catalog.read')
  get(@Param('id', ParseIntPipe) id: number) { return this.catalog.adminGet(id); }

  @Post('products') @Admin('catalog.write')
  async create(@Body() body: any, @CurrentPrincipal() p: Principal) {
    const id = await this.catalog.upsertProduct({ ...body, id: undefined }, { type: 'FIRST_PARTY' }, p.sub);
    await this.audit.record(p, 'product.create', 'product', id, undefined, body);
    return { id };
  }

  @Put('products/:id') @Admin('catalog.write')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentPrincipal() p: Principal) {
    const before = await this.prisma.product.findUnique({ where: { id } });
    if (!before) throw new NotFoundException();
    await this.catalog.upsertProduct({ ...body, id }, { type: 'FIRST_PARTY' }, p.sub);
    await this.audit.record(p, 'product.update', 'product', id, before, body);
    return { id };
  }

  @Post('products/:id/duplicate') @Admin('catalog.write')
  async duplicate(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const src = await this.catalog.adminGet(id);
    const newId = await this.catalog.upsertProduct({
      name: `${src.name} (Copy)`, categoryId: src.categoryId, brandId: src.brandId, description: src.description, highlights: src.highlights,
      specifications: src.specifications, attributes: src.attributes, tags: src.tags, image: src.image, images: (src.images as string[]) ?? [],
      status: ProductStatus.DRAFT, hsnCode: src.hsnCode, gstRate: src.gstRate ? Number(src.gstRate) : null,
      variants: src.variants.map((v) => ({ sku: `${v.sku}-COPY-${Date.now().toString(36)}`.toUpperCase(), size: v.size, color: v.color, image: v.image })),
    }, { type: 'FIRST_PARTY' }, p.sub);
    return { id: newId };
  }

  @Post('products/bulk') @Admin('catalog.write')
  async bulk(@Body() body: { ids: number[]; action: any }, @CurrentPrincipal() p: Principal) {
    if (!Array.isArray(body.ids) || !body.ids.length) throw new BadRequestException('Select at least one product.');
    const r = await this.catalog.bulkAction(body.ids.map(Number), body.action);
    await this.audit.record(p, `product.bulk.${body.action}`, 'product', null, undefined, body.ids);
    return r;
  }

  @Put('offers/:id/stock') @Admin('catalog.write')
  async setStock(@Param('id', ParseIntPipe) id: number, @Body() body: { quantity: number; warehouseId?: number }, @CurrentPrincipal() p: Principal) {
    const offer = await this.prisma.offer.findUniqueOrThrow({ where: { id } });
    await this.prisma.$transaction((tx) => this.inventory.setQuantity(tx, id, Math.max(0, Math.floor(body.quantity)), 'admin_edit', body.warehouseId));
    await this.catalog.refreshProduct(offer.productId);
    await this.audit.record(p, 'inventory.set', 'offer', id, undefined, body);
    return { ok: true };
  }

  @Put('offers/:id/approval') @Admin('vendors.write')
  async approveOffer(@Param('id', ParseIntPipe) id: number, @Body() body: { status: 'approved' | 'rejected' }, @CurrentPrincipal() p: Principal) {
    const offer = await this.prisma.offer.update({ where: { id }, data: { approvalStatus: body.status } });
    if (body.status === 'approved') await this.prisma.product.updateMany({ where: { id: offer.productId, status: ProductStatus.DRAFT }, data: { status: ProductStatus.ACTIVE } });
    await this.catalog.refreshProduct(offer.productId);
    await this.audit.record(p, `offer.${body.status}`, 'offer', id);
    return offer;
  }

  @Get('export') @Admin('catalog.read')
  async export(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="products-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.write('\uFEFFid,name,slug,category,status,sku,size,color,mrp,price,stock\n');
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    let cursor = 0;
    for (;;) {
      const batch = await this.prisma.product.findMany({ where: { id: { gt: cursor } }, orderBy: { id: 'asc' }, take: 500,
        include: { category: { select: { name: true } }, variants: { include: { offers: { where: { sellerType: 'FIRST_PARTY' }, include: { inventory: true } } } } } });
      if (!batch.length) break;
      for (const p of batch) for (const v of p.variants) {
        const o = v.offers[0];
        res.write([p.id, p.name, p.slug, p.category?.name, p.status, v.sku, v.size, v.color, o?.mrp, o?.price,
          o?.inventory.reduce((s, i) => s + i.quantity, 0)].map(esc).join(',') + '\n');
      }
      cursor = batch[batch.length - 1].id;
    }
    res.end();
  }

  @Get('import/template') @Admin('catalog.write')
  async template(@Res() res: Response, @Query('format') format?: string) {
    if (format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="product-import-template.xlsx"');
      res.send(await this.imports.templateXlsx());
      return;
    }
    res.setHeader('Content-Type', 'text/csv'); res.setHeader('Content-Disposition', 'attachment; filename="product-import-template.csv"');
    res.send(await this.imports.templateCsv());
  }

  @Get('import/jobs') @Admin('catalog.read')
  importJobs() {
    return this.prisma.importJob.findMany({ orderBy: { createdAt: 'desc' }, take: 30, omit: { preview: true, failedRows: true } });
  }

  @Get('import/category-mappings') @Admin('catalog.read')
  categoryMappings() { return this.imports.listCategoryMappings(); }

  @Post('import/category-mappings') @Admin('catalog.write')
  saveCategoryMappings(@Body() b: { mappings: Array<{ source?: string; externalName: string; categoryId: number }> }, @CurrentPrincipal() p: Principal) {
    return this.imports.saveCategoryMappings(b.mappings ?? [], p.sub);
  }

  @Delete('import/category-mappings/:id') @Admin('catalog.write')
  deleteCategoryMapping(@Param('id', ParseIntPipe) id: number) { return this.imports.deleteCategoryMapping(id); }

  @Post('import/preview') @Admin('catalog.write') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  previewImport(@UploadedFile() file: Express.Multer.File, @Body() body: Record<string, string>, @CurrentPrincipal() p: Principal) {
    if (!file) throw new BadRequestException('Choose a CSV or Excel (.xlsx) file to preview.');
    return this.imports.previewFile(file, { type: 'admin', id: p.sub }, {
      source: body.source || 'file',
      duplicateAction: body.duplicateAction === 'skip' ? 'skip' : 'update',
      defaultStatus: (body.defaultStatus as ProductStatus) || ProductStatus.ACTIVE,
      downloadImages: body.downloadImages === undefined ? true : body.downloadImages === 'true' || body.downloadImages === '1',
      // "manual" = our own stock; a supplier id = stock belongs to that supplier (kept by supplier sync).
      stockOwner: body.stockOwner && body.stockOwner !== 'manual' && Number(body.stockOwner) > 0 ? Number(body.stockOwner) : 'manual',
    });
  }

  @Post('import/:id/commit') @Admin('catalog.write')
  async commitImport(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentPrincipal() p: Principal) {
    const job = await this.imports.commitPreview(id, body, p.sub);
    await this.audit.record(p, 'catalog.import.commit', 'import_job', id);
    return job;
  }

  @Get('import/:id/failed') @Admin('catalog.read')
  async downloadFailed(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="import-job-${id}-failed.csv"`);
    res.send(await this.imports.failedRowsCsv(id));
  }

  @Post('import/:id/retry-failed') @Admin('catalog.write')
  async retryFailed(@Param('id', ParseIntPipe) id: number, @Body() body: { rows: Array<Record<string, string>>; sync?: boolean }, @CurrentPrincipal() p: Principal) {
    const job = await this.imports.retryFailed(id, body.rows, { type: 'admin', id: p.sub }, !!body.sync);
    await this.audit.record(p, 'catalog.import.retry', 'import_job', id, undefined, { childJobId: job.id });
    return job;
  }

  @Post('import/:id/rollback') @Admin('catalog.write')
  async rollbackImport(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const res = await this.imports.rollbackJob(id);
    await this.audit.record(p, 'catalog.import.rollback', 'import_job', id, undefined, res);
    return res;
  }

  @Post('import/legacy-backup/preview') @Admin('catalog.write') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  previewLegacyBackup(@UploadedFile() file: Express.Multer.File, @CurrentPrincipal() p: Principal) {
    if (!file) throw new BadRequestException('Choose a .sql database backup file.');
    return this.legacyBackup.previewSqlFile(file, { type: 'admin', id: p.sub });
  }

  @Post('import/legacy-backup/:id/commit') @Admin('catalog.write')
  async commitLegacyBackup(@Param('id', ParseIntPipe) id: number, @Body() body: { overwriteExisting?: boolean }, @CurrentPrincipal() p: Principal) {
    const job = await this.legacyBackup.commitSqlBackup(id, { overwriteExisting: !!body?.overwriteExisting });
    await this.audit.record(p, 'catalog.import.legacy_backup', 'import_job', id);
    return job;
  }

  @Post('import') @Admin('catalog.write') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  importFile(@UploadedFile() file: Express.Multer.File, @CurrentPrincipal() p: Principal) {
    if (!file) throw new BadRequestException('Choose a file to import.');
    return this.imports.start(file, { type: 'admin', id: p.sub });
  }

  @Get('import/:id') @Admin('catalog.read')
  importStatus(@Param('id', ParseIntPipe) id: number) { return this.prisma.importJob.findUniqueOrThrow({ where: { id } }); }

  @Post('upload') @Admin('catalog.write') @UseInterceptors(FileInterceptor('file'))
  async upload(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file');
    const key = await this.storage.save('products', file, undefined, IMAGE_TYPES);
    return { key, url: this.storage.url(key) };
  }

  @Post('reindex') @Admin('settings.write')
  async reindex() { const r = await this.search.reindexAll(); return { ok: true, ...r }; }

  // Categories
  @Get('categories') @Admin('catalog.read')
  categories() { return this.prisma.category.findMany({ orderBy: [{ parentId: 'asc' }, { sortOrder: 'asc' }], include: { _count: { select: { products: true } } } }); }

  @Post('categories') @Admin('catalog.write')
  async createCategory(@Body() b: any, @CurrentPrincipal() p: Principal) {
    const c = await this.prisma.category.create({ data: { name: b.name, slug: slugify(b.slug || b.name), parentId: b.parentId ?? null, description: b.description ?? null,
      image: b.image ?? null, status: b.status ?? 'Active', sortOrder: b.sortOrder ?? 0, showInNav: b.showInNav ?? true, seo: b.seo ?? undefined, storeId: b.storeId ?? null } });
    await this.audit.record(p, 'category.create', 'category', c.id, undefined, b);
    return c;
  }

  @Put('categories/:id') @Admin('catalog.write')
  async updateCategory(@Param('id', ParseIntPipe) id: number, @Body() b: any, @CurrentPrincipal() p: Principal) {
    if (b.parentId === id) throw new BadRequestException('A category cannot be its own parent.');
    const before = await this.prisma.category.findUniqueOrThrow({ where: { id } });
    const c = await this.prisma.category.update({ where: { id }, data: { name: b.name, slug: b.slug ? slugify(b.slug) : undefined, parentId: b.parentId,
      description: b.description, image: b.image, status: b.status, sortOrder: b.sortOrder, showInNav: b.showInNav, seo: b.seo, includeInSitemap: b.includeInSitemap } });
    if (before.slug !== c.slug) {
      await this.prisma.urlRedirect.upsert({ where: { fromPath: `/shop/category/${before.slug}` }, update: { toPath: `/shop/category/${c.slug}` }, create: { fromPath: `/shop/category/${before.slug}`, toPath: `/shop/category/${c.slug}` } });
    }
    await this.audit.record(p, 'category.update', 'category', id, before, b);
    return c;
  }

  @Post('categories/reorder') @Admin('catalog.write')
  async reorder(@Body() b: { order: Array<{ id: number; sortOrder: number; parentId?: number | null }> }) {
    await this.prisma.$transaction(b.order.map((o) => this.prisma.category.update({ where: { id: o.id }, data: { sortOrder: o.sortOrder, ...(o.parentId !== undefined ? { parentId: o.parentId } : {}) } })));
    return { ok: true };
  }

  @Post('categories/:id/move-products') @Admin('catalog.write')
  async moveProducts(@Param('id', ParseIntPipe) id: number, @Body() b: { targetId: number }) {
    const r = await this.prisma.product.updateMany({ where: { categoryId: id }, data: { categoryId: b.targetId } });
    return { moved: r.count };
  }

  @Delete('categories/:id') @Admin('catalog.write')
  async deleteCategory(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const count = await this.prisma.product.count({ where: { categoryId: id } });
    if (count) throw new BadRequestException(`Move the ${count} product(s) in this category first.`);
    await this.prisma.category.delete({ where: { id } });
    await this.audit.record(p, 'category.delete', 'category', id);
    return { ok: true };
  }

  // Brands
  @Get('brands') @Admin('catalog.read')
  brands() { return this.prisma.brand.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { products: true } } } }); }

  @Post('brands') @Admin('catalog.write')
  createBrand(@Body() b: { name: string; logo?: string }) { return this.prisma.brand.create({ data: { name: b.name, slug: slugify(b.name), logo: b.logo } }); }

  @Put('brands/:id') @Admin('catalog.write')
  updateBrand(@Param('id', ParseIntPipe) id: number, @Body() b: { name?: string; logo?: string; isActive?: boolean }) {
    return this.prisma.brand.update({ where: { id }, data: { ...b, ...(b.name ? { slug: slugify(b.name) } : {}) } });
  }

  // Attribute options (sizes / colours)
  @Post('attribute-options') @Admin('catalog.write')
  addOption(@Body() b: { type: string; value: string; hexCode?: string }) { return this.prisma.attributeOption.create({ data: b }); }

  @Delete('attribute-options/:id') @Admin('catalog.write')
  removeOption(@Param('id', ParseIntPipe) id: number) { return this.prisma.attributeOption.delete({ where: { id } }); }

}
