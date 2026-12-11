-- AlterTable
ALTER TABLE `return_requests` ADD COLUMN `pickup_awb` VARCHAR(120) NULL,
    ADD COLUMN `pickup_booked_at` DATETIME(3) NULL,
    ADD COLUMN `pickup_provider` VARCHAR(50) NULL,
    ADD COLUMN `pickup_ref` VARCHAR(120) NULL,
    ADD COLUMN `pickup_status` VARCHAR(80) NULL;

