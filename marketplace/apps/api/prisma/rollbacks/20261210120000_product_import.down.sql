-- ROLLBACK for migration 20261210120000_product_import (development use; see docs/PRODUCT-IMPORT.md).
-- Removes the import tables and job columns. Category mappings and external product references are lost;
-- products, variants, offers and stock are NOT touched. Afterwards run:
--   npx prisma migrate resolve --rolled-back 20261210120000_product_import

-- DropForeignKey
ALTER TABLE `category_mappings` DROP FOREIGN KEY `category_mappings_category_id_fkey`;

-- DropForeignKey
ALTER TABLE `product_external_refs` DROP FOREIGN KEY `product_external_refs_product_id_fkey`;

-- AlterTable
ALTER TABLE `import_jobs` DROP COLUMN `columns`,
    DROP COLUMN `committed_at`,
    DROP COLUMN `created_ids`,
    DROP COLUMN `failed_rows`,
    DROP COLUMN `options`,
    DROP COLUMN `original_name`,
    DROP COLUMN `parent_job_id`,
    DROP COLUMN `preview`,
    DROP COLUMN `source`,
    DROP COLUMN `total_products`,
    DROP COLUMN `warnings`;

-- DropTable
DROP TABLE `category_mappings`;

-- DropTable
DROP TABLE `product_external_refs`;

-- DropTable
DROP TABLE `imported_images`;

