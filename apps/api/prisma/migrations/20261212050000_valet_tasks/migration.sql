BEGIN;
ALTER TYPE "BookingStatus" ADD VALUE 'VALET_ASSIGNED_FOR_CHECK_IN';
ALTER TYPE "BookingStatus" ADD VALUE 'VALET_PICKED_UP';
ALTER TYPE "BookingStatus" ADD VALUE 'VALET_ASSIGNED_FOR_CHECK_OUT';
ALTER TYPE "BookingStatus" ADD VALUE 'VALET_RETURNED';
CREATE TYPE "ValetLeg" AS ENUM ('PICKUP', 'RETURN');

CREATE TABLE valet_tasks (
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE ON UPDATE CASCADE,
  leg "ValetLeg" NOT NULL,
  location VARCHAR(160) NOT NULL CHECK (btrim(location) <> ''),
  valet_id UUID REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  completed_at TIMESTAMPTZ(3),
  PRIMARY KEY (booking_id, leg),
  CHECK (completed_at IS NULL OR valet_id IS NOT NULL)
);
CREATE INDEX valet_tasks_valet_id_leg_idx ON valet_tasks(valet_id, leg);

-- 自驾 3 步，单程 5 步，双程 7 步。完整顺序由应用层按实际行程验证。
ALTER TABLE booking_timeline_events
  DROP CONSTRAINT booking_timeline_step_check,
  ADD CONSTRAINT booking_timeline_step_check CHECK (
    (step = 1 AND status::text = 'BOOKED' AND actor_id IS NULL)
    OR (actor_id IS NOT NULL AND CASE status::text
      WHEN 'VALET_ASSIGNED_FOR_CHECK_IN' THEN step = 2
      WHEN 'VALET_PICKED_UP' THEN step = 3
      WHEN 'CHECKED_IN' THEN step IN (2, 4)
      WHEN 'VALET_ASSIGNED_FOR_CHECK_OUT' THEN step IN (3, 5)
      WHEN 'CHECKED_OUT' THEN step IN (3, 4, 5, 6)
      WHEN 'VALET_RETURNED' THEN step IN (5, 7)
      ELSE false
    END)
  );
CREATE UNIQUE INDEX booking_timeline_events_booking_id_status_key
  ON booking_timeline_events(booking_id, status);
COMMIT;
