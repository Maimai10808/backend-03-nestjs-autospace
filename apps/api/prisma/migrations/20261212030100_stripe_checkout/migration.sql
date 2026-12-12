BEGIN;

ALTER TABLE "bookings"
    DROP CONSTRAINT "bookings_slot_no_overlap",
    ADD CONSTRAINT "bookings_slot_no_overlap" EXCLUDE USING gist (
        "slot_id" WITH =,
        tstzrange("starts_at", "ends_at", '[)') WITH &&
    ) WHERE ("status" <> 'EXPIRED');

CREATE TABLE "payment_checkouts" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "booking_id" UUID NOT NULL,
    "stripe_session_id" TEXT,
    "stripe_session_url" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "payment_checkouts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_checkouts_customer_id_fkey"
        FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "payment_checkouts_booking_id_fkey"
        FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "payment_checkouts_customer_id_request_id_key" ON "payment_checkouts"("customer_id", "request_id");
CREATE UNIQUE INDEX "payment_checkouts_booking_id_key" ON "payment_checkouts"("booking_id");
CREATE UNIQUE INDEX "payment_checkouts_stripe_session_id_key" ON "payment_checkouts"("stripe_session_id");

CREATE TABLE "stripe_webhook_events" (
    "id" TEXT NOT NULL,
    "checkout_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stripe_webhook_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stripe_webhook_events_checkout_id_fkey"
        FOREIGN KEY ("checkout_id") REFERENCES "payment_checkouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "stripe_webhook_events_checkout_id_idx" ON "stripe_webhook_events"("checkout_id");

COMMIT;
