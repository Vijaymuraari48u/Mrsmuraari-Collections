-- CreateTable
CREATE TABLE `stores` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(50) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `currency` VARCHAR(3) NOT NULL DEFAULT 'INR',
    `locale` VARCHAR(10) NOT NULL DEFAULT 'en-IN',
    `branding` JSON NULL,
    `seo_defaults` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `stores_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `store_domains` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `store_id` INTEGER NOT NULL,
    `hostname` VARCHAR(190) NOT NULL,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `store_domains_hostname_key`(`hostname`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `store_products` (
    `store_id` INTEGER NOT NULL,
    `product_id` INTEGER NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `price_adjust_pct` DECIMAL(6, 2) NULL,
    `seo_title` VARCHAR(255) NULL,
    `meta_description` TEXT NULL,

    INDEX `store_products_product_id_idx`(`product_id`),
    PRIMARY KEY (`store_id`, `product_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `settings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `store_id` INTEGER NULL,
    `key` VARCHAR(120) NOT NULL,
    `value` TEXT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `settings_store_id_key_key`(`store_id`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `email` VARCHAR(190) NOT NULL,
    `phone` VARCHAR(30) NULL,
    `password_hash` VARCHAR(255) NULL,
    `google_id` VARCHAR(64) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'active',
    `email_verified_at` DATETIME(3) NULL,
    `verification_token` VARCHAR(100) NULL,
    `reset_token` VARCHAR(100) NULL,
    `reset_token_expires_at` DATETIME(3) NULL,
    `affiliate_id` INTEGER NULL,
    `preferred_language` VARCHAR(5) NOT NULL DEFAULT 'en',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    UNIQUE INDEX `users_google_id_key`(`google_id`),
    INDEX `users_affiliate_id_idx`(`affiliate_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `addresses` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `label` VARCHAR(50) NOT NULL DEFAULT 'Home',
    `first_name` VARCHAR(80) NULL,
    `last_name` VARCHAR(80) NULL,
    `recipient_name` VARCHAR(150) NULL,
    `company` VARCHAR(150) NULL,
    `address_line` VARCHAR(255) NULL,
    `address_line_2` VARCHAR(255) NULL,
    `landmark` VARCHAR(255) NULL,
    `city` VARCHAR(100) NULL,
    `state` VARCHAR(100) NULL,
    `country` VARCHAR(100) NOT NULL DEFAULT 'India',
    `pincode` VARCHAR(20) NULL,
    `full_address` TEXT NULL,
    `phone` VARCHAR(30) NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `addresses_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `admin_users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `store_id` INTEGER NULL,
    `name` VARCHAR(120) NOT NULL DEFAULT 'Administrator',
    `email` VARCHAR(190) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role_id` INTEGER NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'active',
    `reset_token` VARCHAR(64) NULL,
    `reset_token_expires_at` DATETIME(3) NULL,
    `failed_attempts` INTEGER NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `admin_users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `roles` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(50) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `permissions` JSON NOT NULL,

    UNIQUE INDEX `roles_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `login_attempts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `identifier` VARCHAR(190) NOT NULL,
    `scope` VARCHAR(20) NOT NULL DEFAULT 'customer',
    `ip_address` VARCHAR(45) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `login_attempts_identifier_scope_created_at_idx`(`identifier`, `scope`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `one_time_codes` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `purpose` VARCHAR(20) NOT NULL,
    `subject` VARCHAR(40) NOT NULL,
    `email` VARCHAR(190) NOT NULL,
    `salt` CHAR(32) NOT NULL,
    `code_hash` CHAR(64) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `ip` VARCHAR(45) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `one_time_codes_purpose_subject_idx`(`purpose`, `subject`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `actor_type` VARCHAR(20) NOT NULL,
    `actor_id` INTEGER NULL,
    `action` VARCHAR(100) NOT NULL,
    `entity` VARCHAR(60) NOT NULL,
    `entity_id` VARCHAR(60) NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `ip` VARCHAR(45) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_entity_entity_id_idx`(`entity`, `entity_id`),
    INDEX `audit_logs_actor_type_actor_id_idx`(`actor_type`, `actor_id`),
    INDEX `audit_logs_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `categories` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `store_id` INTEGER NULL,
    `parent_id` INTEGER NULL,
    `name` VARCHAR(100) NOT NULL,
    `slug` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `image` VARCHAR(255) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'Active',
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `show_in_nav` BOOLEAN NOT NULL DEFAULT true,
    `seo` JSON NULL,
    `include_in_sitemap` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `categories_slug_key`(`slug`),
    INDEX `categories_parent_id_idx`(`parent_id`),
    INDEX `categories_status_show_in_nav_sort_order_idx`(`status`, `show_in_nav`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `brands` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(120) NOT NULL,
    `slug` VARCHAR(150) NOT NULL,
    `logo` VARCHAR(255) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `brands_name_key`(`name`),
    UNIQUE INDEX `brands_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `products` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `category_id` INTEGER NULL,
    `brand_id` INTEGER NULL,
    `name` VARCHAR(255) NOT NULL,
    `slug` VARCHAR(190) NOT NULL,
    `description` LONGTEXT NULL,
    `highlights` TEXT NULL,
    `specifications` JSON NULL,
    `attributes` JSON NULL,
    `tags` TEXT NULL,
    `image` VARCHAR(255) NULL,
    `images` JSON NULL,
    `status` ENUM('ACTIVE', 'DRAFT', 'INACTIVE', 'OUT_OF_STOCK', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
    `is_featured` BOOLEAN NOT NULL DEFAULT false,
    `sort_order` INTEGER NULL,
    `view_count` INTEGER NOT NULL DEFAULT 0,
    `hsn_code` VARCHAR(50) NULL,
    `gst_rate` DECIMAL(5, 2) NULL,
    `tax_included` BOOLEAN NOT NULL DEFAULT false,
    `weight_kg` DECIMAL(10, 3) NULL,
    `length_cm` DECIMAL(10, 2) NULL,
    `width_cm` DECIMAL(10, 2) NULL,
    `height_cm` DECIMAL(10, 2) NULL,
    `is_free_shipping` BOOLEAN NOT NULL DEFAULT false,
    `shipping_class` VARCHAR(100) NULL,
    `seo` JSON NULL,
    `include_in_sitemap` BOOLEAN NOT NULL DEFAULT true,
    `price_from` DECIMAL(12, 2) NULL,
    `mrp_from` DECIMAL(12, 2) NULL,
    `in_stock` BOOLEAN NOT NULL DEFAULT true,
    `rating_avg` DECIMAL(3, 2) NOT NULL DEFAULT 0,
    `rating_count` INTEGER NOT NULL DEFAULT 0,
    `created_by_id` INTEGER NULL,
    `created_by_vendor` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `products_slug_key`(`slug`),
    INDEX `products_category_id_status_idx`(`category_id`, `status`),
    INDEX `products_brand_id_idx`(`brand_id`),
    INDEX `products_status_is_featured_sort_order_idx`(`status`, `is_featured`, `sort_order`),
    INDEX `products_updated_at_idx`(`updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_variants` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `product_id` INTEGER NOT NULL,
    `sku` VARCHAR(100) NOT NULL,
    `barcode` VARCHAR(64) NULL,
    `size` VARCHAR(50) NULL,
    `color` VARCHAR(50) NULL,
    `attributes` JSON NULL,
    `image` VARCHAR(255) NULL,
    `images` JSON NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `legacy_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `product_variants_sku_key`(`sku`),
    UNIQUE INDEX `product_variants_legacy_id_key`(`legacy_id`),
    INDEX `product_variants_product_id_idx`(`product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attribute_options` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `type` VARCHAR(30) NOT NULL,
    `value` VARCHAR(80) NOT NULL,
    `hex_code` VARCHAR(7) NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `attribute_options_type_value_key`(`type`, `value`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `offers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `product_id` INTEGER NOT NULL,
    `variant_id` INTEGER NOT NULL,
    `seller_type` ENUM('FIRST_PARTY', 'VENDOR', 'SUPPLIER') NOT NULL,
    `vendor_id` INTEGER NULL,
    `supplier_id` INTEGER NULL,
    `seller_sku` VARCHAR(100) NULL,
    `mrp` DECIMAL(12, 2) NOT NULL,
    `price` DECIMAL(12, 2) NOT NULL,
    `cost_price` DECIMAL(12, 2) NULL,
    `priority` INTEGER NOT NULL DEFAULT 100,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `approval_status` VARCHAR(20) NOT NULL DEFAULT 'approved',
    `handling_days` INTEGER NOT NULL DEFAULT 2,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `offers_product_id_is_active_idx`(`product_id`, `is_active`),
    INDEX `offers_vendor_id_idx`(`vendor_id`),
    INDEX `offers_supplier_id_idx`(`supplier_id`),
    UNIQUE INDEX `offers_variant_id_seller_type_vendor_id_supplier_id_key`(`variant_id`, `seller_type`, `vendor_id`, `supplier_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `warehouses` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(50) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `vendor_id` INTEGER NULL,
    `address` JSON NULL,
    `pincode` VARCHAR(10) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `warehouses_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `offer_id` INTEGER NOT NULL,
    `warehouse_id` INTEGER NOT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 0,
    `reserved` INTEGER NOT NULL DEFAULT 0,
    `low_stock_at` INTEGER NOT NULL DEFAULT 5,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `inventory_offer_id_warehouse_id_key`(`offer_id`, `warehouse_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory_movements` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `inventory_id` INTEGER NOT NULL,
    `delta` INTEGER NOT NULL,
    `reason` VARCHAR(40) NOT NULL,
    `reference` VARCHAR(100) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `inventory_movements_inventory_id_created_at_idx`(`inventory_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `import_jobs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kind` VARCHAR(30) NOT NULL,
    `owner_type` VARCHAR(20) NOT NULL,
    `owner_id` INTEGER NULL,
    `filename` VARCHAR(255) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'queued',
    `total_rows` INTEGER NOT NULL DEFAULT 0,
    `processed` INTEGER NOT NULL DEFAULT 0,
    `created` INTEGER NOT NULL DEFAULT 0,
    `updated` INTEGER NOT NULL DEFAULT 0,
    `failed` INTEGER NOT NULL DEFAULT 0,
    `errors` JSON NULL,
    `started_at` DATETIME(3) NULL,
    `finished_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `import_jobs_owner_type_owner_id_idx`(`owner_type`, `owner_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vendors` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `store_id` INTEGER NULL,
    `display_name` VARCHAR(150) NOT NULL,
    `slug` VARCHAR(150) NOT NULL,
    `legal_name` VARCHAR(200) NULL,
    `email` VARCHAR(190) NOT NULL,
    `phone` VARCHAR(30) NULL,
    `gstin` VARCHAR(15) NULL,
    `pan` VARCHAR(10) NULL,
    `address` JSON NULL,
    `bank_details` JSON NULL,
    `status` ENUM('PENDING', 'APPROVED', 'SUSPENDED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `kyc_status` VARCHAR(20) NOT NULL DEFAULT 'not_submitted',
    `commission_pct` DECIMAL(5, 2) NOT NULL DEFAULT 15,
    `settlement_cycle` VARCHAR(20) NOT NULL DEFAULT 'weekly',
    `rating` DECIMAL(3, 2) NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `vendors_slug_key`(`slug`),
    UNIQUE INDEX `vendors_email_key`(`email`),
    INDEX `vendors_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vendor_users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendor_id` INTEGER NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `email` VARCHAR(190) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` VARCHAR(20) NOT NULL DEFAULT 'owner',
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `vendor_users_email_key`(`email`),
    INDEX `vendor_users_vendor_id_idx`(`vendor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vendor_documents` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendor_id` INTEGER NOT NULL,
    `doc_type` VARCHAR(40) NOT NULL,
    `file_path` VARCHAR(255) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `review_note` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `vendor_documents_vendor_id_idx`(`vendor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `support_tickets` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendor_id` INTEGER NULL,
    `user_id` INTEGER NULL,
    `subject` VARCHAR(200) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'open',
    `messages` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `support_tickets_vendor_id_status_idx`(`vendor_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `suppliers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(50) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `adapter` VARCHAR(40) NOT NULL,
    `country` VARCHAR(2) NOT NULL DEFAULT 'IN',
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `config` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `suppliers_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_products` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `supplier_id` INTEGER NOT NULL,
    `external_id` VARCHAR(100) NOT NULL,
    `product_id` INTEGER NULL,
    `external_category_id` VARCHAR(100) NULL,
    `external_category_name` VARCHAR(150) NULL,
    `supplier_cost` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `previous_supplier_cost` DECIMAL(12, 2) NULL,
    `retail_mrp` DECIMAL(12, 2) NULL,
    `selling_price` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `min_selling_price` DECIMAL(12, 2) NULL,
    `margin_value` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `margin_type` VARCHAR(20) NOT NULL DEFAULT 'percentage',
    `stock` INTEGER NOT NULL DEFAULT 0,
    `stock_status` VARCHAR(30) NOT NULL DEFAULT 'in_stock',
    `approval_status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `sync_status` VARCHAR(20) NOT NULL DEFAULT 'draft',
    `sync_error` TEXT NULL,
    `raw_data` JSON NULL,
    `last_synced_at` DATETIME(3) NULL,
    `last_price_change_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `supplier_products_product_id_idx`(`product_id`),
    INDEX `supplier_products_approval_status_idx`(`approval_status`),
    INDEX `supplier_products_sync_status_idx`(`sync_status`),
    UNIQUE INDEX `supplier_products_supplier_id_external_id_key`(`supplier_id`, `external_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_variants` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `supplier_product_id` INTEGER NOT NULL,
    `external_variant_id` VARCHAR(100) NOT NULL,
    `external_sku` VARCHAR(100) NULL,
    `variant_id` INTEGER NULL,
    `size` VARCHAR(50) NULL,
    `color` VARCHAR(50) NULL,
    `supplier_cost` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `selling_price` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `stock` INTEGER NOT NULL DEFAULT 0,
    `stock_status` VARCHAR(30) NOT NULL DEFAULT 'in_stock',
    `last_synced_at` DATETIME(3) NULL,

    INDEX `supplier_variants_variant_id_idx`(`variant_id`),
    UNIQUE INDEX `supplier_variants_supplier_product_id_external_variant_id_key`(`supplier_product_id`, `external_variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_orders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `supplier_id` INTEGER NOT NULL,
    `order_id` INTEGER NOT NULL,
    `order_group_id` INTEGER NULL,
    `external_order_id` VARCHAR(100) NULL,
    `external_sub_order_id` VARCHAR(100) NULL,
    `idempotency_key` VARCHAR(120) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'ready',
    `supplier_total` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `shipping_cost` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `payment_type` VARCHAR(10) NOT NULL DEFAULT 'prepaid',
    `courier_name` VARCHAR(100) NULL,
    `awb_number` VARCHAR(100) NULL,
    `tracking_url` VARCHAR(500) NULL,
    `tracking_status` VARCHAR(100) NULL,
    `submitted_at` DATETIME(3) NULL,
    `shipped_at` DATETIME(3) NULL,
    `delivered_at` DATETIME(3) NULL,
    `error_message` TEXT NULL,
    `raw_response` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `supplier_orders_idempotency_key_key`(`idempotency_key`),
    INDEX `supplier_orders_order_id_idx`(`order_id`),
    INDEX `supplier_orders_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_sync_runs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `supplier_id` INTEGER NOT NULL,
    `trigger` VARCHAR(20) NOT NULL DEFAULT 'manual',
    `action` VARCHAR(20) NOT NULL DEFAULT 'stock',
    `products_checked` INTEGER NOT NULL DEFAULT 0,
    `variants_checked` INTEGER NOT NULL DEFAULT 0,
    `stock_changes` INTEGER NOT NULL DEFAULT 0,
    `price_changes` INTEGER NOT NULL DEFAULT 0,
    `errors_count` INTEGER NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completed_at` DATETIME(3) NULL,

    INDEX `supplier_sync_runs_supplier_id_started_at_idx`(`supplier_id`, `started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplier_api_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `supplier_id` INTEGER NOT NULL,
    `endpoint` VARCHAR(255) NOT NULL,
    `method` VARCHAR(10) NOT NULL DEFAULT 'GET',
    `request_payload` LONGTEXT NULL,
    `response_status` INTEGER NULL,
    `response_body` LONGTEXT NULL,
    `error_message` TEXT NULL,
    `duration_ms` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `supplier_api_logs_supplier_id_created_at_idx`(`supplier_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `carts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `token` VARCHAR(64) NOT NULL,
    `user_id` INTEGER NULL,
    `store_id` INTEGER NULL,
    `coupon_code` VARCHAR(60) NULL,
    `affiliate_code` VARCHAR(60) NULL,
    `email` VARCHAR(190) NULL,
    `phone` VARCHAR(30) NULL,
    `customer_name` VARCHAR(120) NULL,
    `marketing_consent` BOOLEAN NOT NULL DEFAULT false,
    `status` VARCHAR(20) NOT NULL DEFAULT 'active',
    `reminder_count` INTEGER NOT NULL DEFAULT 0,
    `reminder_sent_at` DATETIME(3) NULL,
    `converted_order_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `carts_token_key`(`token`),
    INDEX `carts_user_id_idx`(`user_id`),
    INDEX `carts_status_updated_at_idx`(`status`, `updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cart_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `cart_id` INTEGER NOT NULL,
    `offer_id` INTEGER NOT NULL,
    `quantity` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `cart_items_cart_id_offer_id_key`(`cart_id`, `offer_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `wishlists` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `product_id` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `wishlists_user_id_product_id_key`(`user_id`, `product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `coupons` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `store_id` INTEGER NULL,
    `code` VARCHAR(60) NOT NULL,
    `campaign_name` VARCHAR(150) NULL,
    `internal_description` TEXT NULL,
    `type` VARCHAR(20) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `max_discount` DECIMAL(12, 2) NULL,
    `max_shipping_discount` DECIMAL(12, 2) NULL,
    `min_purchase` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `applicability_type` VARCHAR(30) NOT NULL DEFAULT 'entire_store',
    `eligibility_type` VARCHAR(30) NOT NULL DEFAULT 'everyone',
    `valid_from` DATETIME(3) NULL,
    `valid_until` DATETIME(3) NULL,
    `usage_limit` INTEGER NULL,
    `per_user_limit` INTEGER NULL,
    `usage_count` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `affiliate_id` INTEGER NULL,
    `product_ids` JSON NULL,
    `category_ids` JSON NULL,
    `customer_ids` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `coupons_code_key`(`code`),
    INDEX `coupons_affiliate_id_idx`(`affiliate_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `coupon_usages` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `coupon_id` INTEGER NOT NULL,
    `user_id` INTEGER NULL,
    `order_id` INTEGER NOT NULL,
    `discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `order_total` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `coupon_usages_coupon_id_user_id_idx`(`coupon_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `orders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_number` VARCHAR(40) NOT NULL,
    `store_id` INTEGER NULL,
    `user_id` INTEGER NULL,
    `guest_name` VARCHAR(100) NULL,
    `guest_email` VARCHAR(190) NULL,
    `guest_phone` VARCHAR(30) NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED') NOT NULL DEFAULT 'PENDING',
    `payment_method` VARCHAR(30) NOT NULL DEFAULT 'cod',
    `payment_status` ENUM('PENDING', 'PAID', 'FAILED', 'PARTIALLY_PAID', 'REFUNDED', 'PARTIALLY_REFUNDED') NOT NULL DEFAULT 'PENDING',
    `subtotal` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `shipping_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `amount_paid` DECIMAL(12, 2) NULL,
    `coupon_code` VARCHAR(60) NULL,
    `shipping` JSON NOT NULL,
    `shipping_address_text` TEXT NULL,
    `shipping_pincode` VARCHAR(10) NULL,
    `checkout_fingerprint` CHAR(64) NULL,
    `affiliate_id` INTEGER NULL,
    `affiliate_coupon_code` VARCHAR(60) NULL,
    `return_status` VARCHAR(20) NOT NULL DEFAULT 'None',
    `refund_status` VARCHAR(20) NOT NULL DEFAULT 'None',
    `refund_amount` DECIMAL(12, 2) NULL,
    `expected_delivery` DATETIME(3) NULL,
    `delivered_at` DATETIME(3) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `notes` TEXT NULL,
    `legacy` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `orders_order_number_key`(`order_number`),
    INDEX `orders_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `orders_status_created_at_idx`(`status`, `created_at`),
    INDEX `orders_payment_status_idx`(`payment_status`),
    INDEX `orders_affiliate_id_idx`(`affiliate_id`),
    INDEX `orders_checkout_fingerprint_idx`(`checkout_fingerprint`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_groups` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `seller_type` ENUM('FIRST_PARTY', 'VENDOR', 'SUPPLIER') NOT NULL,
    `vendor_id` INTEGER NULL,
    `supplier_id` INTEGER NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED') NOT NULL DEFAULT 'PENDING',
    `subtotal` DECIMAL(12, 2) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `order_groups_order_id_idx`(`order_id`),
    INDEX `order_groups_vendor_id_status_idx`(`vendor_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `order_group_id` INTEGER NULL,
    `product_id` INTEGER NULL,
    `variant_id` INTEGER NULL,
    `offer_id` INTEGER NULL,
    `product_name` VARCHAR(255) NOT NULL,
    `sku` VARCHAR(100) NULL,
    `size` VARCHAR(50) NULL,
    `color` VARCHAR(50) NULL,
    `image` VARCHAR(255) NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `unit_price` DECIMAL(12, 2) NOT NULL,
    `line_total` DECIMAL(12, 2) NOT NULL,
    `gst_rate` DECIMAL(5, 2) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `order_items_order_id_idx`(`order_id`),
    INDEX `order_items_product_id_idx`(`product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `status` VARCHAR(100) NOT NULL,
    `notes` TEXT NULL,
    `actor` VARCHAR(60) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `order_history_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `provider` VARCHAR(30) NOT NULL DEFAULT 'razorpay',
    `provider_order_id` VARCHAR(100) NULL,
    `provider_payment_id` VARCHAR(100) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `currency` VARCHAR(3) NOT NULL DEFAULT 'INR',
    `status` VARCHAR(20) NOT NULL DEFAULT 'created',
    `method` VARCHAR(30) NULL,
    `raw` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payments_provider_order_id_key`(`provider_order_id`),
    UNIQUE INDEX `payments_provider_payment_id_key`(`provider_payment_id`),
    INDEX `payments_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refunds` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `payment_id` INTEGER NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `reason` VARCHAR(255) NULL,
    `method` VARCHAR(30) NOT NULL DEFAULT 'original',
    `status` VARCHAR(20) NOT NULL DEFAULT 'initiated',
    `provider_refund_id` VARCHAR(100) NULL,
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `refunds_provider_refund_id_key`(`provider_refund_id`),
    INDEX `refunds_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `return_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `order_item_id` INTEGER NULL,
    `vendor_id` INTEGER NULL,
    `reason` VARCHAR(255) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'requested',
    `resolution` VARCHAR(30) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `return_requests_order_id_idx`(`order_id`),
    INDEX `return_requests_vendor_id_status_idx`(`vendor_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `source` VARCHAR(30) NOT NULL,
    `event_id` VARCHAR(150) NOT NULL,
    `event_type` VARCHAR(80) NOT NULL,
    `payload_hash` CHAR(64) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'processed',
    `processed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `webhook_events_source_event_id_key`(`source`, `event_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vendor_commissions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendor_id` INTEGER NOT NULL,
    `order_item_id` INTEGER NOT NULL,
    `item_value` DECIMAL(12, 2) NOT NULL,
    `commission_pct` DECIMAL(5, 2) NOT NULL,
    `commission` DECIMAL(12, 2) NOT NULL,
    `commission_tax` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `tcs` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `net_payable` DECIMAL(12, 2) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `settlement_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `vendor_commissions_order_item_id_key`(`order_item_id`),
    INDEX `vendor_commissions_vendor_id_status_idx`(`vendor_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `settlements` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vendor_id` INTEGER NOT NULL,
    `period_start` DATETIME(3) NOT NULL,
    `period_end` DATETIME(3) NOT NULL,
    `gross_sales` DECIMAL(12, 2) NOT NULL,
    `commission` DECIMAL(12, 2) NOT NULL,
    `taxes` DECIMAL(12, 2) NOT NULL,
    `adjustments` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `net_payout` DECIMAL(12, 2) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'draft',
    `reference` VARCHAR(120) NULL,
    `paid_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `settlements_vendor_id_status_idx`(`vendor_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `affiliate_packages` (
    `key` VARCHAR(20) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `pct` DECIMAL(5, 2) NOT NULL,
    `price` DECIMAL(10, 2) NOT NULL,
    `tag` VARCHAR(120) NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `affiliates` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(120) NOT NULL,
    `first_name` VARCHAR(60) NULL,
    `last_name` VARCHAR(60) NULL,
    `gender` VARCHAR(20) NULL,
    `profile_photo` VARCHAR(255) NULL,
    `email` VARCHAR(190) NOT NULL,
    `phone` VARCHAR(30) NULL,
    `social_link` VARCHAR(255) NULL,
    `address` JSON NULL,
    `pan` VARCHAR(10) NULL,
    `payout_method` VARCHAR(4) NULL,
    `upi_id` VARCHAR(100) NULL,
    `bank_holder` VARCHAR(100) NULL,
    `bank_account` VARCHAR(20) NULL,
    `bank_ifsc` VARCHAR(11) NULL,
    `password_hash` VARCHAR(255) NULL,
    `coupon_code` VARCHAR(30) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `package` VARCHAR(20) NOT NULL DEFAULT 'free',
    `package_activated_at` DATETIME(3) NULL,
    `custom_pct` DECIMAL(5, 2) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `affiliates_email_key`(`email`),
    UNIQUE INDEX `affiliates_coupon_code_key`(`coupon_code`),
    INDEX `affiliates_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `affiliate_commissions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `affiliate_id` INTEGER NOT NULL,
    `order_id` INTEGER NULL,
    `order_ref` VARCHAR(60) NOT NULL,
    `invoice_number` VARCHAR(60) NULL,
    `customer_name` VARCHAR(120) NULL,
    `coupon_code` VARCHAR(30) NULL,
    `original_value` DECIMAL(12, 2) NOT NULL,
    `discount_pct` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `eligible_value` DECIMAL(12, 2) NOT NULL,
    `shipping_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `grand_total` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `commission_pct` DECIMAL(5, 2) NOT NULL,
    `commission_base` VARCHAR(5) NOT NULL DEFAULT 'paid',
    `commission_amount` DECIMAL(12, 2) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `payment_status` VARCHAR(30) NULL,
    `store_status` VARCHAR(30) NULL,
    `order_date` DATE NOT NULL,
    `delivered_on` DATE NULL,
    `credited_at` DATETIME(3) NULL,
    `source` VARCHAR(10) NOT NULL DEFAULT 'store',
    `lines` JSON NULL,
    `notes` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `affiliate_commissions_order_id_key`(`order_id`),
    UNIQUE INDEX `affiliate_commissions_order_ref_key`(`order_ref`),
    INDEX `affiliate_commissions_affiliate_id_status_idx`(`affiliate_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `wallet_entries` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `affiliate_id` INTEGER NOT NULL,
    `type` VARCHAR(6) NOT NULL,
    `kind` VARCHAR(12) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `commission_id` INTEGER NULL,
    `withdrawal_id` INTEGER NULL,
    `tx_ref` VARCHAR(60) NULL,
    `note` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `wallet_entries_affiliate_id_created_at_idx`(`affiliate_id`, `created_at`),
    UNIQUE INDEX `wallet_entries_commission_id_kind_key`(`commission_id`, `kind`),
    UNIQUE INDEX `wallet_entries_withdrawal_id_kind_key`(`withdrawal_id`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `withdrawals` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `affiliate_id` INTEGER NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `pay_to` VARCHAR(255) NULL,
    `pay_method` VARCHAR(4) NULL,
    `pay_holder` VARCHAR(100) NULL,
    `pay_account` VARCHAR(100) NULL,
    `pay_ifsc` VARCHAR(11) NULL,
    `payout_id` VARCHAR(40) NULL,
    `pay_key` VARCHAR(36) NULL,
    `payout_status` VARCHAR(20) NULL,
    `reference` VARCHAR(120) NULL,
    `reason` VARCHAR(255) NULL,
    `last_error` VARCHAR(255) NULL,
    `sent_at` DATETIME(3) NULL,
    `decided_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `withdrawals_pay_key_key`(`pay_key`),
    INDEX `withdrawals_affiliate_id_status_idx`(`affiliate_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `package_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `payment_uid` VARCHAR(40) NULL,
    `affiliate_id` INTEGER NOT NULL,
    `package` VARCHAR(20) NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `gateway` VARCHAR(30) NOT NULL DEFAULT 'razorpay',
    `method` VARCHAR(10) NOT NULL DEFAULT 'manual',
    `gateway_order_id` VARCHAR(40) NULL,
    `gateway_payment_id` VARCHAR(40) NULL,
    `payment_ref` VARCHAR(120) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'initiated',
    `gateway_verified` BOOLEAN NOT NULL DEFAULT false,
    `previous_package` VARCHAR(20) NULL,
    `proof_path` VARCHAR(255) NULL,
    `note` VARCHAR(255) NULL,
    `admin_remarks` TEXT NULL,
    `approved_by` VARCHAR(160) NULL,
    `paid_at` DATETIME(3) NULL,
    `decided_at` DATETIME(3) NULL,
    `activated_at` DATETIME(3) NULL,
    `log` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `package_requests_payment_uid_key`(`payment_uid`),
    INDEX `package_requests_affiliate_id_idx`(`affiliate_id`),
    INDEX `package_requests_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `affiliate_announcements` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(255) NOT NULL,
    `message` TEXT NOT NULL,
    `image_url` VARCHAR(255) NULL,
    `cta_text` VARCHAR(80) NULL,
    `cta_url` VARCHAR(500) NULL,
    `target_type` VARCHAR(10) NOT NULL DEFAULT 'all',
    `target_tiers` JSON NULL,
    `target_ids` JSON NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'published',
    `is_pinned` BOOLEAN NOT NULL DEFAULT false,
    `published_at` DATETIME(3) NULL,
    `expires_at` DATETIME(3) NULL,
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `affiliate_announcements_status_published_at_expires_at_idx`(`status`, `published_at`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `affiliate_announcement_reads` (
    `announcement_id` INTEGER NOT NULL,
    `affiliate_id` INTEGER NOT NULL,
    `read_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`announcement_id`, `affiliate_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reviews` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `product_id` INTEGER NOT NULL,
    `user_id` INTEGER NULL,
    `order_id` INTEGER NULL,
    `order_item_id` INTEGER NULL,
    `rating` TINYINT NOT NULL DEFAULT 5,
    `title` VARCHAR(255) NULL,
    `body` TEXT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `verified_purchase` BOOLEAN NOT NULL DEFAULT false,
    `images` JSON NULL,
    `admin_reply` TEXT NULL,
    `admin_replied_at` DATETIME(3) NULL,
    `legacy_source` VARCHAR(20) NULL,
    `legacy_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `reviews_order_item_id_key`(`order_item_id`),
    INDEX `reviews_product_id_status_idx`(`product_id`, `status`),
    UNIQUE INDEX `reviews_legacy_source_legacy_id_key`(`legacy_source`, `legacy_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review_reminders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `order_item_id` INTEGER NOT NULL,
    `product_id` INTEGER NOT NULL,
    `delivery_date` DATETIME(3) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `dismissed_at` DATETIME(3) NULL,
    `last_reminded_at` DATETIME(3) NULL,
    `reminder_count` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `review_reminders_order_item_id_key`(`order_item_id`),
    INDEX `review_reminders_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shipping_providers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(50) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `priority` INTEGER NOT NULL DEFAULT 10,
    `capabilities` JSON NULL,
    `settings` JSON NULL,

    UNIQUE INDEX `shipping_providers_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shipments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `order_group_id` INTEGER NULL,
    `provider_code` VARCHAR(50) NOT NULL,
    `provider_order_id` VARCHAR(120) NULL,
    `provider_shipment_id` VARCHAR(120) NULL,
    `awb_number` VARCHAR(120) NULL,
    `courier_name` VARCHAR(150) NULL,
    `courier_company_id` VARCHAR(64) NULL,
    `shipping_cost` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `cod_charges` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `payment_mode` VARCHAR(20) NOT NULL DEFAULT 'Prepaid',
    `weight_kg` DECIMAL(8, 3) NOT NULL DEFAULT 0.5,
    `dimensions` JSON NULL,
    `status` VARCHAR(80) NOT NULL DEFAULT 'CREATED',
    `pickup_status` VARCHAR(120) NULL,
    `label_url` TEXT NULL,
    `manifest_url` TEXT NULL,
    `tracking_url` TEXT NULL,
    `expected_delivery_date` DATE NULL,
    `idempotency_key` VARCHAR(128) NOT NULL,
    `is_cancelled` BOOLEAN NOT NULL DEFAULT false,
    `cancel_reason` VARCHAR(255) NULL,
    `last_sync_at` DATETIME(3) NULL,
    `last_error` TEXT NULL,
    `raw` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shipments_idempotency_key_key`(`idempotency_key`),
    INDEX `shipments_order_id_idx`(`order_id`),
    INDEX `shipments_awb_number_idx`(`awb_number`),
    INDEX `shipments_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tracking_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shipment_id` INTEGER NULL,
    `order_id` INTEGER NOT NULL,
    `provider_code` VARCHAR(50) NOT NULL,
    `awb_number` VARCHAR(120) NULL,
    `event_hash` CHAR(64) NOT NULL,
    `normalized_status` VARCHAR(64) NOT NULL,
    `raw_status` VARCHAR(150) NOT NULL,
    `location` VARCHAR(150) NULL,
    `remarks` TEXT NULL,
    `event_time` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `tracking_events_event_hash_key`(`event_hash`),
    INDEX `tracking_events_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shipping_api_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `provider_code` VARCHAR(50) NOT NULL,
    `operation` VARCHAR(100) NOT NULL,
    `order_id` INTEGER NULL,
    `endpoint` VARCHAR(255) NOT NULL,
    `request_body` LONGTEXT NULL,
    `status` INTEGER NULL,
    `response_body` LONGTEXT NULL,
    `duration_ms` INTEGER NOT NULL DEFAULT 0,
    `is_success` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `shipping_api_logs_provider_code_created_at_idx`(`provider_code`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pin_codes` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `pincode` CHAR(6) NOT NULL,
    `office_name` VARCHAR(150) NOT NULL,
    `office_type` VARCHAR(20) NULL,
    `delivery` VARCHAR(30) NULL,
    `district` VARCHAR(120) NOT NULL,
    `state` VARCHAR(120) NOT NULL,
    `latitude` DECIMAL(11, 7) NULL,
    `longitude` DECIMAL(11, 7) NULL,
    `row_hash` CHAR(40) NOT NULL,

    UNIQUE INDEX `pin_codes_row_hash_key`(`row_hash`),
    INDEX `pin_codes_pincode_idx`(`pincode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `blogs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(255) NOT NULL,
    `slug` VARCHAR(190) NOT NULL,
    `excerpt` TEXT NULL,
    `content` LONGTEXT NULL,
    `featured_image` VARCHAR(255) NULL,
    `author_name` VARCHAR(120) NULL,
    `category` VARCHAR(100) NULL,
    `tags` TEXT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'Draft',
    `is_featured` BOOLEAN NOT NULL DEFAULT false,
    `views_count` INTEGER NOT NULL DEFAULT 0,
    `seo_title` VARCHAR(255) NULL,
    `meta_description` TEXT NULL,
    `published_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `blogs_slug_key`(`slug`),
    INDEX `blogs_status_published_at_idx`(`status`, `published_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `announcement_bar_messages` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `store_id` INTEGER NULL,
    `campaign_name` VARCHAR(150) NOT NULL,
    `message_text` VARCHAR(500) NOT NULL,
    `link_url` VARCHAR(500) NULL,
    `open_new_tab` BOOLEAN NOT NULL DEFAULT false,
    `start_at` DATETIME(3) NULL,
    `end_at` DATETIME(3) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `priority` INTEGER NOT NULL DEFAULT 10,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `announcement_bar_messages_is_active_sort_order_priority_idx`(`is_active`, `sort_order`, `priority`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `contact_inquiries` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `email` VARCHAR(190) NOT NULL,
    `subject` VARCHAR(150) NOT NULL,
    `message` TEXT NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'new',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `url_redirects` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `from_path` VARCHAR(255) NOT NULL,
    `to_path` VARCHAR(255) NOT NULL,
    `status_code` INTEGER NOT NULL DEFAULT 301,
    `hits` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `url_redirects_from_path_key`(`from_path`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `marketing_platforms` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `platform_key` VARCHAR(40) NOT NULL,
    `platform_name` VARCHAR(80) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT false,
    `connection_status` VARCHAR(20) NOT NULL DEFAULT 'disconnected',
    `account_name` VARCHAR(150) NULL,
    `account_id` VARCHAR(150) NULL,
    `credentials_enc` TEXT NULL,
    `token_expires_at` DATETIME(3) NULL,
    `settings` JSON NULL,
    `insights` JSON NULL,
    `last_synced_at` DATETIME(3) NULL,
    `last_error` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `marketing_platforms_platform_key_key`(`platform_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `marketing_posts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `product_id` INTEGER NULL,
    `platform` VARCHAR(40) NOT NULL,
    `campaign_title` VARCHAR(255) NULL,
    `caption` TEXT NULL,
    `hashtags` TEXT NULL,
    `image_url` VARCHAR(500) NULL,
    `target_url` VARCHAR(500) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'draft',
    `scheduled_at` DATETIME(3) NULL,
    `published_at` DATETIME(3) NULL,
    `external_post_id` VARCHAR(150) NULL,
    `external_post_url` VARCHAR(500) NULL,
    `error_message` TEXT NULL,
    `idempotency_key` VARCHAR(120) NULL,
    `retry_count` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `marketing_posts_idempotency_key_key`(`idempotency_key`),
    INDEX `marketing_posts_platform_status_idx`(`platform`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `seo_backlinks` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `source_url` VARCHAR(500) NOT NULL,
    `target_url` VARCHAR(500) NOT NULL,
    `anchor_text` VARCHAR(255) NULL,
    `domain` VARCHAR(190) NULL,
    `domain_authority` INTEGER NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `rel_type` VARCHAR(20) NULL,
    `category` VARCHAR(60) NULL,
    `notes` TEXT NULL,
    `last_checked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_conversations` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `session_id` VARCHAR(128) NOT NULL,
    `user_id` INTEGER NULL,
    `language` VARCHAR(10) NOT NULL DEFAULT 'en',
    `channel` VARCHAR(20) NOT NULL DEFAULT 'text',
    `auto_detected` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ai_conversations_session_id_idx`(`session_id`),
    INDEX `ai_conversations_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_messages` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `conversation_id` BIGINT NOT NULL,
    `role` VARCHAR(20) NOT NULL,
    `content` TEXT NOT NULL,
    `intent` VARCHAR(50) NULL,
    `detection_status` VARCHAR(20) NULL,
    `matched_product_ids` JSON NULL,
    `tokens_in` INTEGER NOT NULL DEFAULT 0,
    `tokens_out` INTEGER NOT NULL DEFAULT 0,
    `cost_inr` DECIMAL(10, 4) NOT NULL DEFAULT 0,
    `latency_ms` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ai_messages_conversation_id_idx`(`conversation_id`),
    INDEX `ai_messages_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_usage_daily` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `usage_date` DATE NOT NULL,
    `total_requests` INTEGER NOT NULL DEFAULT 0,
    `total_tokens_in` BIGINT NOT NULL DEFAULT 0,
    `total_tokens_out` BIGINT NOT NULL DEFAULT 0,
    `estimated_cost_inr` DECIMAL(10, 4) NOT NULL DEFAULT 0,
    `voice_requests` INTEGER NOT NULL DEFAULT 0,
    `image_searches` INTEGER NOT NULL DEFAULT 0,
    `tts_requests` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ai_usage_daily_usage_date_key`(`usage_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `voice_announcements` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `event_key` VARCHAR(120) NOT NULL,
    `category` VARCHAR(30) NOT NULL,
    `event_type` VARCHAR(60) NOT NULL,
    `priority` TINYINT NOT NULL DEFAULT 2,
    `order_id` INTEGER NULL,
    `affiliate_id` INTEGER NULL,
    `vendor_id` INTEGER NULL,
    `product_id` INTEGER NULL,
    `tracking_id` VARCHAR(120) NULL,
    `message_text` TEXT NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'queued',
    `event_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `played_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `voice_announcements_event_key_key`(`event_key`),
    INDEX `voice_announcements_category_idx`(`category`),
    INDEX `voice_announcements_status_event_at_idx`(`status`, `event_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `audience` VARCHAR(20) NOT NULL,
    `audience_id` INTEGER NULL,
    `type` VARCHAR(60) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `body` TEXT NULL,
    `data` JSON NULL,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_audience_audience_id_read_at_idx`(`audience`, `audience_id`, `read_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `store_domains` ADD CONSTRAINT `store_domains_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `store_products` ADD CONSTRAINT `store_products_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `store_products` ADD CONSTRAINT `store_products_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `settings` ADD CONSTRAINT `settings_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `addresses` ADD CONSTRAINT `addresses_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `admin_users` ADD CONSTRAINT `admin_users_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `admin_users` ADD CONSTRAINT `admin_users_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `categories` ADD CONSTRAINT `categories_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `categories` ADD CONSTRAINT `categories_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_brand_id_fkey` FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `offers` ADD CONSTRAINT `offers_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `offers` ADD CONSTRAINT `offers_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `offers` ADD CONSTRAINT `offers_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `offers` ADD CONSTRAINT `offers_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `warehouses` ADD CONSTRAINT `warehouses_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory` ADD CONSTRAINT `inventory_offer_id_fkey` FOREIGN KEY (`offer_id`) REFERENCES `offers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory` ADD CONSTRAINT `inventory_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_movements` ADD CONSTRAINT `inventory_movements_inventory_id_fkey` FOREIGN KEY (`inventory_id`) REFERENCES `inventory`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vendor_users` ADD CONSTRAINT `vendor_users_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vendor_documents` ADD CONSTRAINT `vendor_documents_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `support_tickets` ADD CONSTRAINT `support_tickets_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplier_products` ADD CONSTRAINT `supplier_products_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplier_products` ADD CONSTRAINT `supplier_products_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplier_variants` ADD CONSTRAINT `supplier_variants_supplier_product_id_fkey` FOREIGN KEY (`supplier_product_id`) REFERENCES `supplier_products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplier_orders` ADD CONSTRAINT `supplier_orders_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplier_orders` ADD CONSTRAINT `supplier_orders_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplier_sync_runs` ADD CONSTRAINT `supplier_sync_runs_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplier_api_logs` ADD CONSTRAINT `supplier_api_logs_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `carts` ADD CONSTRAINT `carts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_cart_id_fkey` FOREIGN KEY (`cart_id`) REFERENCES `carts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_offer_id_fkey` FOREIGN KEY (`offer_id`) REFERENCES `offers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wishlists` ADD CONSTRAINT `wishlists_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wishlists` ADD CONSTRAINT `wishlists_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coupons` ADD CONSTRAINT `coupons_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coupon_usages` ADD CONSTRAINT `coupon_usages_coupon_id_fkey` FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coupon_usages` ADD CONSTRAINT `coupon_usages_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coupon_usages` ADD CONSTRAINT `coupon_usages_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_groups` ADD CONSTRAINT `order_groups_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_groups` ADD CONSTRAINT `order_groups_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_order_group_id_fkey` FOREIGN KEY (`order_group_id`) REFERENCES `order_groups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_offer_id_fkey` FOREIGN KEY (`offer_id`) REFERENCES `offers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_history` ADD CONSTRAINT `order_history_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `return_requests` ADD CONSTRAINT `return_requests_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vendor_commissions` ADD CONSTRAINT `vendor_commissions_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vendor_commissions` ADD CONSTRAINT `vendor_commissions_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vendor_commissions` ADD CONSTRAINT `vendor_commissions_settlement_id_fkey` FOREIGN KEY (`settlement_id`) REFERENCES `settlements`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `settlements` ADD CONSTRAINT `settlements_vendor_id_fkey` FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `affiliate_commissions` ADD CONSTRAINT `affiliate_commissions_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `affiliate_commissions` ADD CONSTRAINT `affiliate_commissions_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wallet_entries` ADD CONSTRAINT `wallet_entries_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `withdrawals` ADD CONSTRAINT `withdrawals_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `package_requests` ADD CONSTRAINT `package_requests_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `affiliate_announcement_reads` ADD CONSTRAINT `affiliate_announcement_reads_announcement_id_fkey` FOREIGN KEY (`announcement_id`) REFERENCES `affiliate_announcements`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `review_reminders` ADD CONSTRAINT `review_reminders_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shipments` ADD CONSTRAINT `shipments_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tracking_events` ADD CONSTRAINT `tracking_events_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ai_messages` ADD CONSTRAINT `ai_messages_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `ai_conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

