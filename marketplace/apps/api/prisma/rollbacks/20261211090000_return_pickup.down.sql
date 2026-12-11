-- ROLLBACK for migration 20261211090000_return_pickup (development use).
-- Removes the return-pickup columns. Return requests themselves are NOT touched; only the booked pickup
-- reference (courier, AWB, status) is lost. Afterwards run:
--   npx prisma migrate resolve --rolled-back 20261211090000_return_pickup

ALTER TABLE `return_requests` DROP COLUMN `pickup_awb`,
    DROP COLUMN `pickup_booked_at`,
    DROP COLUMN `pickup_provider`,
    DROP COLUMN `pickup_ref`,
    DROP COLUMN `pickup_status`;
