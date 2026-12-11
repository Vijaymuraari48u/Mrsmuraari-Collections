-- AlterTable
ALTER TABLE `import_jobs` ADD COLUMN `columns` JSON NULL,
    ADD COLUMN `committed_at` DATETIME(3) NULL,
    ADD COLUMN `created_ids` JSON NULL,
    ADD COLUMN `failed_rows` JSON NULL,
    ADD COLUMN `options` JSON NULL,
    ADD COLUMN `original_name` VARCHAR(255) NULL,
    ADD COLUMN `parent_job_id` INTEGER NULL,
    ADD COLUMN `preview` JSON NULL,
    ADD COLUMN `source` VARCHAR(20) NOT NULL DEFAULT 'file',
    ADD COLUMN `total_products` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `warnings` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `category_mappings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `source` VARCHAR(60) NOT NULL DEFAULT 'any',
    `external_key` VARCHAR(190) NOT NULL,
    `external_name` VARCHAR(255) NOT NULL,
    `category_id` INTEGER NOT NULL,
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `category_mappings_category_id_idx`(`category_id`),
    UNIQUE INDEX `category_mappings_source_external_key_key`(`source`, `external_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_external_refs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `source` VARCHAR(60) NOT NULL,
    `external_id` VARCHAR(100) NOT NULL,
    `product_id` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `product_external_refs_product_id_idx`(`product_id`),
    UNIQUE INDEX `product_external_refs_source_external_id_key`(`source`, `external_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `imported_images` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `url_hash` CHAR(64) NOT NULL,
    `url` TEXT NOT NULL,
    `storage_key` VARCHAR(255) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `imported_images_url_hash_key`(`url_hash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `category_mappings` ADD CONSTRAINT `category_mappings_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_external_refs` ADD CONSTRAINT `product_external_refs_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

