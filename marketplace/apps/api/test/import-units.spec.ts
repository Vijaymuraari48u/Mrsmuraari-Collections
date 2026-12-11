import { CategoryMapperService, categoryKey, normCategory } from '../src/modules/catalog/category-mapper.service';
import { isPrivateAddress } from '../src/modules/catalog/image-fetcher.service';
import { cleanHtml } from '../src/common/html';
import { LegacyBackupService } from '../src/modules/catalog/legacy-backup.service';

/** Pure logic behind Product Import: no database needed. */

const CATS = [
  { id: 1, name: 'Sarees', slug: 'sarees', parentId: null },
  { id: 2, name: 'Silk Sarees', slug: 'silk-sarees', parentId: 1 },
  { id: 3, name: 'Cotton Sarees', slug: 'cotton-sarees', parentId: 1 },
  { id: 4, name: 'Kurtis', slug: 'kurtis', parentId: null },
  { id: 5, name: 'Lehengas', slug: 'lehengas', parentId: null },
];
const mapperWith = (mappings: Array<{ source: string; externalKey: string; categoryId: number }> = []) => {
  const prisma = {
    category: { findMany: async () => CATS },
    categoryMapping: { findMany: async ({ where }: any) => mappings.filter((m) => where.source.in.includes(m.source)) },
  };
  return new CategoryMapperService(prisma as any);
};

describe('category mapping (never creates categories)', () => {
  it('normalises names and paths', () => {
    expect(normCategory('  Silk  Sarees & Dupattas! ')).toBe('silk sarees and dupattas');
    expect(categoryKey('Women > Ethnic', 'Silk Sarees').key).toBe('women > ethnic > silk sarees');
    expect(categoryKey('Women/Ethnic').parts).toEqual(['Women', 'Ethnic']);
  });

  it('matches exact names, singular/plural and nested paths', async () => {
    const m = await mapperWith().matcher();
    expect(m.match('Kurtis')).toMatchObject({ categoryId: 4, kind: 'exact' });
    expect(m.match('Kurti')).toMatchObject({ categoryId: 4, kind: 'exact' });
    expect(m.match('Sarees', 'Silk Sarees')).toMatchObject({ categoryId: 2, kind: 'exact' });
    expect(m.match('Sarees > Cotton Sarees')).toMatchObject({ categoryId: 3 });
  });

  it('finds our category inside a different supplier tree', async () => {
    const m = await mapperWith().matcher('shescale');
    expect(m.match('Women Ethnic Wear > Silk Saree').categoryId).toBe(2);
    expect(m.match('Lehenga Choli').categoryId).toBe(5);
  });

  it('falls back to the parent when a subcategory is unknown, and reports truly unknown ones', async () => {
    const m = await mapperWith().matcher();
    expect(m.match('Sarees', 'Banarasi Sarees')).toMatchObject({ categoryId: 1, kind: 'parent' });
    expect(m.match('Kurta Sets')).toMatchObject({ categoryId: null, kind: 'none' });
    expect(m.match('')).toMatchObject({ categoryId: null, kind: 'none' });
  });

  it('saved mappings win, supplier-specific before global', async () => {
    const m = await mapperWith([
      { source: 'any', externalKey: 'kurta sets', categoryId: 4 },
      { source: 'shescale', externalKey: 'kurta sets', categoryId: 5 },
    ]).matcher('SheScale');
    expect(m.match('Kurta Sets')).toMatchObject({ categoryId: 5, kind: 'mapping' });
    const g = await mapperWith([{ source: 'any', externalKey: 'kurta sets', categoryId: 4 }]).matcher('other');
    expect(g.match('Kurta Sets')).toMatchObject({ categoryId: 4, kind: 'mapping' });
  });
});

describe('image download safety', () => {
  it('flags internal addresses', () => {
    ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.10', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']
      .forEach((ip) => expect(isPrivateAddress(ip)).toBe(true));
    ['8.8.8.8', '142.250.183.100', '172.32.0.1', '2606:4700::1111'].forEach((ip) => expect(isPrivateAddress(ip)).toBe(false));
  });
});

describe('rich text cleaning', () => {
  it('keeps formatting and removes scripts, handlers and javascript links', () => {
    const out = cleanHtml('<p>Hi <b>there</b></p><script>alert(1)</script><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">x</a><iframe src="https://a"></iframe>')!;
    expect(out).toContain('<p>Hi <b>there</b></p>');
    expect(out).not.toMatch(/script|onerror|javascript:|iframe/);
    expect(cleanHtml('   ')).toBeNull();
    expect(cleanHtml(null)).toBeNull();
  });
});

describe('old-site .sql backup parsing', () => {
  const svc = new LegacyBackupService({} as any, {} as any, {} as any, {} as any, {} as any);
  it('reads column names from CREATE TABLE when INSERT has none (mysqldump default)', () => {
    const dump = [
      'CREATE TABLE `products` (',
      '  `id` int NOT NULL AUTO_INCREMENT,',
      '  `name` varchar(255) NOT NULL,',
      '  `price` decimal(10,2) DEFAULT NULL,',
      '  `offer_price` decimal(10,2) DEFAULT NULL,',
      '  PRIMARY KEY (`id`)',
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;',
      "INSERT INTO `products` VALUES (7,'It\\'s silk; really',5999.00,3999.00),(8,'Kurti',999.00,NULL);",
      "INSERT INTO `orders` VALUES (1,'a'),(2,'b'),(3,'c');",
    ].join('\n');
    const out = svc.parseSqlDump(dump);
    expect(out.products).toHaveLength(2);
    expect(out.products[0]).toMatchObject({ id: 7, name: "It's silk; really", price: 5999, offer_price: 3999 });
    expect(out.products[1].offer_price).toBeNull();
    expect(out.ordersCount).toBe(3);
  });
});
