CREATE TYPE "VehicleType" AS ENUM ('CAR', 'HEAVY', 'BIKE', 'BICYCLE');

CREATE TABLE "garages" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" VARCHAR(75) NOT NULL,
    "description" VARCHAR(400) NOT NULL DEFAULT '',
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "garages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "garages_company_id_fkey"
        FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "garage_addresses" (
    "garage_id" UUID NOT NULL,
    "address" VARCHAR(160) NOT NULL,
    "zone" VARCHAR(60) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "garage_addresses_pkey" PRIMARY KEY ("garage_id"),
    CONSTRAINT "garage_addresses_garage_id_fkey"
        FOREIGN KEY ("garage_id") REFERENCES "garages"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "garage_addresses_latitude_check" CHECK ("latitude" BETWEEN -90 AND 90),
    CONSTRAINT "garage_addresses_longitude_check" CHECK ("longitude" BETWEEN -180 AND 180)
);

CREATE TABLE "slots" (
    "id" UUID NOT NULL,
    "garage_id" UUID NOT NULL,
    "type" "VehicleType" NOT NULL,
    "hourly_rate_cents" INTEGER NOT NULL,
    "length_cm" INTEGER,
    "width_cm" INTEGER,
    "height_cm" INTEGER,
    CONSTRAINT "slots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "slots_garage_id_fkey"
        FOREIGN KEY ("garage_id") REFERENCES "garages"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "slots_rate_check" CHECK ("hourly_rate_cents" >= 0),
    CONSTRAINT "slots_dimensions_check"
        CHECK ("length_cm" > 0 AND "width_cm" > 0 AND "height_cm" > 0)
);

CREATE INDEX "garages_company_id_idx" ON "garages"("company_id");
CREATE INDEX "slots_garage_id_idx" ON "slots"("garage_id");
