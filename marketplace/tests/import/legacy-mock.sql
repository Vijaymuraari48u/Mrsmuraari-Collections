-- FOR THE PRIVATE TEST MySQL ON PORT 3307 ONLY. Never run against the live/main MySQL. Contains fake data.
-- Mock of the OLD PHP site's store database (fake data only) for migration testing.
DROP DATABASE IF EXISTS mm_legacy_store_mock;
CREATE DATABASE mm_legacy_store_mock CHARACTER SET utf8mb4;
USE mm_legacy_store_mock;
CREATE TABLE categories (id INT PRIMARY KEY, parent_id INT NULL, name VARCHAR(100), slug VARCHAR(150), status VARCHAR(20) DEFAULT 'Active');
INSERT INTO categories VALUES (3,NULL,'Sarees','sarees','Active'),(7,3,'Silk Sarees','silk-sarees','Active'),(12,NULL,'Kurtis','kurtis','Active');
CREATE TABLE products (id INT PRIMARY KEY, category_id INT, name VARCHAR(255), slug VARCHAR(190), description TEXT, price DECIMAL(10,2), offer_price DECIMAL(10,2), cost_price DECIMAL(10,2),
  stock INT, sku VARCHAR(100), image VARCHAR(255), additional_images TEXT, is_active TINYINT DEFAULT 1, status VARCHAR(20) DEFAULT 'Active', hsn_code VARCHAR(20), gst_rate DECIMAL(5,2), weight DECIMAL(10,3), brand VARCHAR(120), created_at DATETIME);
INSERT INTO products VALUES
 (101,7,'Old Site Silk Saree','old-site-silk-saree','Silk',7999,5999,3500,3,'OLD-101','101.jpg','["101b.jpg","101c.jpg"]',1,'Active','5007',5,0.8,'MrsMuraari','2025-05-01 10:00:00'),
 (205,12,'Old Site Kurti','old-site-kurti','Cotton',1499,0,600,0,'OLD-205','205.jpg',NULL,1,'Active','6204',5,0.3,NULL,'2025-06-01 10:00:00'),
 (333,12,'Old Hidden Kurti','old-hidden-kurti','',999,799,NULL,5,'OLD-333',NULL,NULL,0,'Active',NULL,NULL,NULL,NULL,'2025-07-01 10:00:00');
CREATE TABLE product_variants (id INT PRIMARY KEY, product_id INT, sku VARCHAR(100), size VARCHAR(50), color VARCHAR(50), stock INT);
INSERT INTO product_variants VALUES (5001,205,'OLD-205-M','M','Blue',4),(5002,205,'OLD-205-L','L','Blue',2);
CREATE TABLE users (id INT PRIMARY KEY, name VARCHAR(120), email VARCHAR(190), phone VARCHAR(20), password VARCHAR(255), status VARCHAR(20) DEFAULT 'active', created_at DATETIME);
INSERT INTO users VALUES (41,'Test Customer A','customer.a@example.test','9000000101','$2y$10$abcdefghijklmnopqrstuuJ0z9lIqxB3eO8yN9Q6d7uS7mZ8Qe1Jm','active','2025-04-01 09:00:00'),
 (42,'Test Customer B','customer.b@example.test','9000000102','$2y$10$abcdefghijklmnopqrstuuJ0z9lIqxB3eO8yN9Q6d7uS7mZ8Qe1Jm','active','2025-04-02 09:00:00');
CREATE TABLE orders (id INT PRIMARY KEY, user_id INT, status VARCHAR(30), payment_status VARCHAR(30), payment_method VARCHAR(30), total_amount DECIMAL(12,2), shipping_amount DECIMAL(10,2),
  shipping_name VARCHAR(120), shipping_phone VARCHAR(30), shipping_address TEXT, shipping_city VARCHAR(80), shipping_state VARCHAR(80), shipping_pincode VARCHAR(10), created_at DATETIME);
INSERT INTO orders VALUES (1001,41,'delivered','paid','razorpay',5999,0,'Test Customer A','9000000101','1 Test Street','Chennai','Tamil Nadu','600001','2025-08-01 12:00:00'),
 (1002,42,'shipped','pending','cod',2998,0,'Test Customer B','9000000102','2 Test Street','Madurai','Tamil Nadu','625001','2025-08-02 12:00:00');
CREATE TABLE order_items (id INT PRIMARY KEY, order_id INT, product_id INT, product_name VARCHAR(255), size VARCHAR(50), color VARCHAR(50), quantity INT, price DECIMAL(10,2), created_at DATETIME);
INSERT INTO order_items VALUES (9001,1001,101,'Old Site Silk Saree',NULL,NULL,1,5999,'2025-08-01 12:00:00'),(9002,1002,205,'Old Site Kurti','M','Blue',1,1499,'2025-08-02 12:00:00'),(9003,1002,205,'Old Site Kurti','L','Blue',1,1499,'2025-08-02 12:00:00');
CREATE TABLE order_history (id INT PRIMARY KEY, order_id INT, status VARCHAR(30), notes TEXT, created_at DATETIME);
INSERT INTO order_history VALUES (1,1001,'delivered','Delivered','2025-08-05 12:00:00');
DROP DATABASE IF EXISTS mm_migration_target;
CREATE DATABASE mm_migration_target CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT SELECT ON mm_legacy_store_mock.* TO 'mm_app'@'127.0.0.1';
GRANT ALL ON mm_migration_target.* TO 'mm_app'@'127.0.0.1';
