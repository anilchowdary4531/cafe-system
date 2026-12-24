-- Phase 3A: Geo-index on shop_addresses for bounding-box retail shop discovery

CREATE INDEX IF NOT EXISTS "shop_addresses_latitude_longitude_idx"
  ON "shop_addresses" ("latitude", "longitude");
