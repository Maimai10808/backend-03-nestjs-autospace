BEGIN;

ALTER TYPE "BookingStatus" ADD VALUE 'CHECKED_IN';
ALTER TYPE "BookingStatus" ADD VALUE 'CHECKED_OUT';

-- 第六、七课的确认事件都位于第 1 步，已有记录保留原时间。
ALTER TABLE "booking_timeline_events"
  ADD COLUMN "step" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "actor_id" UUID REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "booking_timeline_step_check" CHECK (
    ("step" = 1 AND "status"::text = 'BOOKED' AND "actor_id" IS NULL)
    OR ("step" = 2 AND "status"::text = 'CHECKED_IN' AND "actor_id" IS NOT NULL)
    OR ("step" = 3 AND "status"::text = 'CHECKED_OUT' AND "actor_id" IS NOT NULL)
  );

CREATE UNIQUE INDEX "booking_timeline_events_booking_id_step_key"
  ON "booking_timeline_events" ("booking_id", "step");
DROP INDEX "booking_timeline_events_booking_id_idx";

COMMIT;
