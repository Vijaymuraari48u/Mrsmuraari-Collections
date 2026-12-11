jest.mock('../src/common/html', () => ({
  cleanHtml: (s: string | null | undefined) => (s ? String(s).trim() || null : null),
}));

import ExcelJS from 'exceljs';
import { PrismaService } from '../src/common/prisma.service';
import { JobsService } from '../src/common/infra/jobs.service';
import { StorageService } from '../src/common/infra/storage.service';
import { SearchService } from '../src/modules/search/search.service';
import { SeoService } from '../src/modules/seo/seo.service';
import { InventoryService } from '../src/modules/catalog/inventory.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CategoryMapperService } from '../src/modules/catalog/category-mapper.service';
import { ImageFetcherService } from '../src/modules/catalog/image-fetcher.service';
import { ImportService, TEMPLATE_COLUMNS } from '../src/modules/catalog/import.service';
import { LegacyBackupService } from '../src/modules/catalog/legacy-backup.service';
import { SettingsService } from '../src/common/settings.service';

const COLS = TEMPLATE_COLUMNS.map(([c]) => c);

/**
 * Integration tests against the local development database (`mrsmuraari_market_dev`).
 * Every test cleans up its created records via rollbackJob / deleteMany so the dev DB stays clean.
 */
describe('Product Import & Migration System', () => {
  let prisma: PrismaService;
  let storage: StorageService;
  let imports: ImportService;
  let legacyBackup: LegacyBackupService;
  let testCatId: number;
  let testSubCatId: number;
  const createdJobIds: number[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();

    // Ensure clean state for test products if a previous run aborted
    await prisma.product.deleteMany({
      where: {
        OR: [
          { slug: { startsWith: 'test-import-prod-' } },
          { slug: { startsWith: 'bulk-test-' } },
          { slug: { startsWith: 'test-retry-' } },
        ],
      },
    });

    // Ensure a test category & subcategory exist (MrsMuraari structure)
    const parent = await prisma.category.upsert({
      where: { slug: 'test-sarees-import' },
      update: {},
      create: { name: 'Test Sarees Import', slug: 'test-sarees-import', status: 'Active' },
    });
    testCatId = parent.id;
    const sub = await prisma.category.upsert({
      where: { slug: 'test-silk-sarees-import' },
      update: {},
      create: { name: 'Test Silk Sarees Import', slug: 'test-silk-sarees-import', parentId: parent.id, status: 'Active' },
    });
    testSubCatId = sub.id;

    // Ensure default warehouse exists for InventoryService
    await prisma.warehouse.upsert({
      where: { code: 'MM-MAIN' },
      update: {},
      create: { code: 'MM-MAIN', name: 'MrsMuraari main warehouse' },
    });

    storage = new StorageService();
    const jobs = new JobsService();
    const settings = new SettingsService(prisma);
    const seo = new SeoService(prisma, settings, storage);
    const search = new SearchService(prisma, jobs, seo);
    const inventory = new InventoryService(prisma);
    const catalog = new CatalogService(prisma, search, inventory, storage, seo);
    const mapper = new CategoryMapperService(prisma);
    const imageFetcher = new ImageFetcherService(prisma, storage);
    imports = new ImportService(prisma, jobs, storage, catalog, inventory, mapper, imageFetcher);
    imports.onModuleInit();
    legacyBackup = new LegacyBackupService(prisma, storage, inventory, catalog, mapper);
  });

  afterAll(async () => {
    for (const jid of createdJobIds) {
      await imports.rollbackJob(jid).catch(() => undefined);
    }
    await prisma.categoryMapping.deleteMany({ where: { source: 'test-supplier' } });
    await prisma.category.deleteMany({ where: { id: { in: [testSubCatId, testCatId] } } });
    await prisma.$disconnect();
  });

  const waitForJob = async (id: number) => {
    for (let i = 0; i < 120; i++) {
      const j = await imports.get(id);
      if (['completed', 'failed', 'rolled_back'].includes(j.status)) return j;
      await new Promise((r) => setTimeout(r, 150));
    }
    return imports.get(id);
  };

  it('parses legacy SQL dump safely without executing SQL', () => {
    const sql = `
      INSERT INTO \`categories\` (\`id\`, \`name\`, \`slug\`) VALUES (9001, 'Test Sarees Import', 'test-sarees-import');
      INSERT INTO \`products\` (\`id\`, \`name\`, \`category_id\`, \`price\`, \`mrp\`, \`sku\`, \`status\`) VALUES
      (99001, 'Legacy Kanjivaram', 9001, 4500.00, 6000.00, 'LEG-99001', 'active');
      INSERT INTO \`product_variants\` (\`id\`, \`product_id\`, \`sku\`, \`size\`, \`color\`, \`price\`, \`stock\`) VALUES
      (88001, 99001, 'LEG-99001-RED', 'Free Size', 'Red', 4500.00, 7);
      INSERT INTO \`orders\` (\`id\`, \`order_number\`) VALUES (1, 'AUR-000001');
    `;
    const parsed = legacyBackup.parseSqlDump(sql);
    expect(parsed.categories).toHaveLength(1);
    expect(parsed.products).toHaveLength(1);
    expect(parsed.variants).toHaveLength(1);
    expect(parsed.ordersCount).toBe(1);
    expect(parsed.products[0].id).toBe(99001);
  });

  it('previews and imports 10 multi-variant products from Excel (.xlsx) with pipe images, SEO, GST, HSN, and category mapping', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Products');
    ws.addRow(COLS);

    const makeRow = (o: Record<string, string>) => COLS.map((c) => o[c] ?? '');

    for (let i = 1; i <= 10; i++) {
      for (const [color, size] of [['Crimson', 'M'], ['Indigo', 'L']]) {
        ws.addRow(
          makeRow({
            product_code: `test-import-prod-${i}`,
            supplier: 'test-supplier',
            supplier_product_id: `SUP-TEN-${i}`,
            name: `Test Luxury Saree ${i}`,
            category: i <= 5 ? 'Test Sarees Import' : 'Supplier Unmapped Ethnic',
            subcategory: i <= 5 ? 'Test Silk Sarees Import' : '',
            brand: 'MrsMuraari',
            description: `Rich handloom description for saree ${i}`,
            highlights: 'Pure Silk | Handloom',
            tags: 'silk,test',
            status: 'ACTIVE',
            hsn_code: '5007',
            gst_rate: '5',
            weight_kg: '0.75',
            sku: `MM-TEST10-${i}-${color.toUpperCase()}`,
            size,
            color,
            mrp: '5999',
            price: '4499',
            cost_price: '2800',
            stock: '12',
            image: `https://example.com/p${i}-${color}-1.jpg`,
            images: `https://example.com/p${i}-${color}-2.jpg|https://example.com/p${i}-${color}-3.jpg`,
            seo_title: `SEO Title Saree ${i}`,
            meta_description: `Meta description for saree ${i}`,
            focus_keywords: `silk saree ${i}, handloom`,
          }),
        );
      }
    }

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const catCountBefore = await prisma.category.count();

    // Step 1: Preview (must NOT save products or create categories)
    const previewJob = await imports.previewFile(
      {
        buffer: buf,
        mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: buf.length,
        originalname: 'ten-products.xlsx',
      },
      { type: 'admin', id: 1 },
      { source: 'test-supplier', downloadImages: false },
    );
    createdJobIds.push(previewJob.id);

    expect(previewJob.status).toBe('preview');
    const pv = previewJob.preview as any;
    expect(pv.summary.rows).toBe(20);
    expect(pv.summary.products).toBe(10);
    expect(pv.summary.create).toBe(10);

    const prodCheckBefore = await prisma.product.findFirst({ where: { slug: 'test-import-prod-1' } });
    expect(prodCheckBefore).toBeNull();

    // Step 2: Commit with mapping for the unmapped supplier category & process
    await imports.commitPreview(
      previewJob.id,
      {
        categoryMappings: [{ externalName: 'Supplier Unmapped Ethnic', categoryId: testSubCatId }],
      },
      1,
    );
    const committed = await waitForJob(previewJob.id);

    expect(committed.status).toBe('completed');
    expect(committed.created).toBe(10);
    expect(committed.failed).toBe(0);

    // MrsMuraari's category count must NOT increase (never replaced/created)
    const catCountAfter = await prisma.category.count();
    expect(catCountAfter).toBe(catCountBefore);

    // Verify product 6 got mapped to testSubCatId, has 2 variants, pipe images, SEO, GST, HSN, external ref
    const p6 = await prisma.product.findFirst({
      where: { externalRefs: { some: { source: 'test-supplier', externalId: 'SUP-TEN-6' } } },
      include: { variants: true, offers: { include: { inventory: true } }, externalRefs: true },
    });
    expect(p6).not.toBeNull();
    expect(p6!.categoryId).toBe(testSubCatId);
    expect(p6!.hsnCode).toBe('5007');
    expect(Number(p6!.gstRate)).toBe(5);
    expect(p6!.variants).toHaveLength(2);
    expect(Array.isArray(p6!.images)).toBe(true);
    expect((p6!.images as string[]).length).toBeGreaterThanOrEqual(2);
    expect((p6!.seo as any)?.focusKeyword).toBe('silk saree 6');
    expect(p6!.offers[0]?.sellerType).toBe('FIRST_PARTY');
    expect(p6!.offers[0]?.inventory[0]?.quantity).toBe(12);

    // Step 3: Re-import same file -> must detect as UPDATE (0 created, 10 updated, 0 duplicates!)
    const dupPreview = await imports.previewFile(
      {
        buffer: buf,
        mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: buf.length,
        originalname: 'ten-products-reimport.xlsx',
      },
      { type: 'admin', id: 1 },
      { source: 'test-supplier', downloadImages: false },
    );
    const dpv = dupPreview.preview as any;
    expect(dpv.summary.create).toBe(0);
    expect(dpv.summary.update).toBe(10);
  }, 30000);

  it('tracks failed rows, allows correction & retry without duplicating successful products', async () => {
    const csv = [
      'name,sku,mrp,price,stock,category',
      'Test Retry Good,MM-RETRY-GOOD,1000,799,5,Test Sarees Import',
      'Test Retry Bad,MM-RETRY-BAD,1000,0,5,Test Sarees Import',
    ].join('\n');

    const preview = await imports.previewFile(
      { buffer: Buffer.from(csv), mimetype: 'text/csv', size: csv.length, originalname: 'retry.csv' },
      { type: 'admin', id: 1 },
      { source: 'test-supplier', downloadImages: false },
    );
    createdJobIds.push(preview.id);

    await imports.commitPreview(preview.id, {}, 1);
    const committed = await waitForJob(preview.id);

    expect(committed.created).toBe(1);
    expect(committed.failed).toBe(1);
    expect((committed.failedRows as any[]).length).toBe(1);

    // Fix the failed row and retry
    const failedCsv = await imports.failedRowsCsv(committed.id);
    expect(failedCsv).toContain('MM-RETRY-BAD');

    const fixedRow = { ...(committed.failedRows as any[])[0].data, price: '899' };
    const child = await imports.retryFailed(committed.id, [fixedRow], { type: 'admin', id: 1 });
    createdJobIds.push(child.id);
    const retryJob = await waitForJob(child.id);

    expect(retryJob.status).toBe('completed');
    expect(retryJob.created).toBe(1);
    expect(retryJob.failed).toBe(0);

    // Good product was NOT duplicated
    const goodCount = await prisma.product.count({ where: { slug: 'test-retry-good' } });
    expect(goodCount).toBe(1);
  }, 20000);

  it('handles bulk import of 50 products (100 variant rows) and clean rollback', async () => {
    const lines = ['product_code,name,sku,size,color,mrp,price,stock,category'];
    for (let i = 1; i <= 50; i++) {
      lines.push(`bulk-test-${i},Bulk Test Item ${i},MM-BULK-${i}-S,S,Gold,2000,1499,10,Test Sarees Import`);
      lines.push(`bulk-test-${i},Bulk Test Item ${i},MM-BULK-${i}-M,M,Gold,2000,1499,10,Test Sarees Import`);
    }
    const csv = lines.join('\n');
    const preview = await imports.previewFile(
      { buffer: Buffer.from(csv), mimetype: 'text/csv', size: csv.length, originalname: 'bulk-50.csv' },
      { type: 'admin', id: 1 },
      { source: 'test-supplier', downloadImages: false },
    );
    createdJobIds.push(preview.id);
    const pv = preview.preview as any;
    expect(pv.summary.rows).toBe(100);
    expect(pv.summary.products).toBe(50);

    await imports.commitPreview(preview.id, {}, 1);
    const committed = await waitForJob(preview.id);
    expect(committed.status).toBe('completed');
    expect(committed.created).toBe(50);
    expect(committed.failed).toBe(0);

    const rb = await imports.rollbackJob(committed.id);
    expect(rb.deleted).toBe(50);
  }, 45000);
});
