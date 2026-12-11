import { adminLogin, check, done, sql, upload } from './imp-lib.mjs';
const a = await adminLogin();
const taken = Number(sql("SELECT MIN(id) FROM products WHERE name LIKE 'Test Kanchipuram%'"));  // a NEW product id that a legacy row will collide with
const base = 900000 + Math.floor(Math.random() * 50000);
const dump = `-- MySQL dump 10.13  Distrib 8.0
DROP TABLE IF EXISTS \`categories\`;
CREATE TABLE \`categories\` (
  \`id\` int NOT NULL AUTO_INCREMENT,
  \`name\` varchar(100) NOT NULL,
  \`slug\` varchar(150) DEFAULT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
LOCK TABLES \`categories\` WRITE;
INSERT INTO \`categories\` VALUES (77,'Silk Sarees','silk-sarees'),(78,'Kurtis','kurtis'),(79,'Party Wear Gowns','gowns');
UNLOCK TABLES;
CREATE TABLE \`products\` (
  \`id\` int NOT NULL AUTO_INCREMENT,
  \`category_id\` int DEFAULT NULL,
  \`name\` varchar(255) NOT NULL,
  \`slug\` varchar(190) DEFAULT NULL,
  \`description\` text,
  \`price\` decimal(10,2) DEFAULT NULL,
  \`offer_price\` decimal(10,2) DEFAULT NULL,
  \`stock\` int DEFAULT 0,
  \`sku\` varchar(100) DEFAULT NULL,
  \`image\` varchar(255) DEFAULT NULL,
  \`additional_images\` text,
  \`is_active\` tinyint(1) DEFAULT 1,
  \`status\` varchar(20) DEFAULT 'Active',
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB AUTO_INCREMENT=999 DEFAULT CHARSET=utf8mb4;
INSERT INTO \`products\` VALUES (${base},77,'Legacy Mysore Silk Saree','legacy-mysore-silk-${base}','<p>Old site; with semicolon</p><script>x()</script>',5999.00,3999.00,4,'LEG-${base}','1700000000_a.jpg','[\\"1700000000_b.jpg\\",\\"1700000000_c.jpg\\"]',1,'Active'),(${base + 1},78,'Legacy Cotton Kurti','legacy-cotton-kurti-${base}','It\\'s cotton',1499.00,NULL,0,'LEG-${base + 1}','k.jpg',NULL,0,'Active'),(${taken},79,'Legacy Gown Same Id','legacy-gown-${base}','',2999.00,2499.00,2,'LEG-GOWN-${base}',NULL,NULL,1,'Active');
CREATE TABLE \`product_variants\` (
  \`id\` int NOT NULL,
  \`product_id\` int NOT NULL,
  \`sku\` varchar(100),
  \`size\` varchar(50),
  \`color\` varchar(50),
  \`price\` decimal(10,2),
  \`offer_price\` decimal(10,2),
  \`stock\` int,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB;
INSERT INTO \`product_variants\` VALUES (${base * 10 + 1},${base + 1},'LEG-${base + 1}-M','M','Blue',1499.00,1199.00,6),(${base * 10 + 2},${base + 1},'LEG-${base + 1}-L','L','Blue',1499.00,1199.00,3);
INSERT INTO \`orders\` VALUES (1,'x'),(2,'y');
`;
let r = await upload(a, '/api/admin/catalog/import/legacy-backup/preview', 'backup.sql', Buffer.from(dump));
const pv = r.j.preview;
check(r.status === 201 && pv?.totalProducts === 3 && pv?.totalVariants === 2 && pv?.ordersInBackup === 2, 'backup parsed without running any SQL', pv);
check(pv?.existingConflicts === 1, 'id already used in the new database is reported', pv?.existingConflicts);
const s0 = pv.sample.find((x) => x.id === base);
check(s0?.price === 3999 && s0?.mrp === 5999, 'preview shows selling price = offer_price, MRP = price', s0);
const before = sql(`SELECT name, slug FROM products WHERE id=${taken}`);
r = await a(`/api/admin/catalog/import/legacy-backup/${r.j.id}/commit`, { method: 'POST', body: { overwriteExisting: true } });
check(r.status === 201 && r.j.status === 'completed', 'backup import completed', r.j.status ?? r.j.message);
check(r.j.created === 2, '2 legacy products created', { created: r.j.created, updated: r.j.updated, failed: r.j.failed, errors: r.j.errors });
check(sql(`SELECT name, slug FROM products WHERE id=${taken}`) === before && JSON.stringify(r.j.errors).includes('different product'), 'existing unrelated product with the same id NOT overwritten', r.j.errors);
const p1 = sql(`SELECT p.id, p.category_id, p.image, JSON_LENGTH(p.images), p.description, o.mrp, o.price FROM products p JOIN offers o ON o.product_id=p.id WHERE p.id=${base}`).split('\t');
check(p1[0] === String(base), 'legacy product id preserved', p1[0]);
check(p1[1] === sql("SELECT id FROM categories WHERE slug='silk-sarees'"), 'old category matched by NAME to our Silk Sarees (not by old id 77)', p1[1]);
check(p1[2] === '1700000000_a.jpg' && p1[3] === '2', 'main image + additional_images kept', p1.slice(2, 4));
check(!p1[4].includes('script') && p1[4].includes('semicolon'), 'description cleaned', p1[4]);
check(p1[5] === '5999.00' && p1[6] === '3999.00', 'MRP 5999 / selling 3999 (not sold at MRP)', p1.slice(5));
const v = sql(`SELECT v.legacy_id, v.size, o.price FROM product_variants v JOIN offers o ON o.variant_id=v.id WHERE v.product_id=${base + 1} ORDER BY v.legacy_id`).split('\n');
check(v.length === 2 && v[0].startsWith(String(base * 10 + 1)) && v[0].endsWith('1199.00'), 'variants keep their old ids (legacy_id) and offer prices', v);
check(sql(`SELECT status FROM products WHERE id=${base + 1}`) === 'INACTIVE', 'is_active = 0 imported as inactive');
check(sql(`SELECT category_id IS NULL FROM products WHERE id=${base}`) === '0', 'categories never created from the backup', sql('SELECT COUNT(*) FROM categories'));
done();
