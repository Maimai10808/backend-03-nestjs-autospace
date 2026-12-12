BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TYPE "BookingStatus" AS ENUM ('BOOKED');

ALTER TABLE "bookings"
    ADD COLUMN "customer_id" UUID,
    ADD COLUMN "vehicle_plate" VARCHAR(16),
    ADD COLUMN "phone" VARCHAR(24),
    ADD COLUMN "hourly_rate_cents" INTEGER,
    ADD COLUMN "total_cents" INTEGER,
    ADD COLUMN "status" "BookingStatus" NOT NULL DEFAULT 'BOOKED',
    ADD CONSTRAINT "bookings_customer_id_fkey"
        FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "bookings_details_check" CHECK (
        (
            "customer_id" IS NULL AND "vehicle_plate" IS NULL AND "phone" IS NULL
            AND "hourly_rate_cents" IS NULL AND "total_cents" IS NULL
        ) OR (
            "customer_id" IS NOT NULL AND "vehicle_plate" IS NOT NULL AND "phone" IS NOT NULL
            AND "hourly_rate_cents" IS NOT NULL AND "hourly_rate_cents" >= 0
            AND "total_cents" IS NOT NULL AND "total_cents" >= 0
        )
    ),
    ADD CONSTRAINT "bookings_slot_no_overlap" EXCLUDE USING gist (
        "slot_id" WITH =,
        tstzrange("starts_at", "ends_at", '[)') WITH &&
    );

CREATE INDEX "bookings_customer_id_idx" ON "bookings"("customer_id");

CREATE TABLE "booking_timeline_events" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "booking_timeline_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "booking_timeline_events_booking_id_fkey"
        FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "booking_timeline_events_booking_id_idx" ON "booking_timeline_events"("booking_id");

COMMIT;
