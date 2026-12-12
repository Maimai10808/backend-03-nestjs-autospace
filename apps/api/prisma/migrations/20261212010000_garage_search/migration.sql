CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bookings_slot_id_fkey"
        FOREIGN KEY ("slot_id") REFERENCES "slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "bookings_time_range_check" CHECK ("starts_at" < "ends_at")
);

CREATE INDEX "bookings_slot_id_starts_at_idx" ON "bookings"("slot_id", "starts_at");
CREATE INDEX "garage_addresses_zone_idx" ON "garage_addresses"("zone");
