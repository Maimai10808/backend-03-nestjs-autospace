BEGIN;

-- 保留原有 verified 值。升级前的状态没有可信的审核人，不补写虚构的历史。
CREATE TABLE garage_reviews (
  id BIGSERIAL PRIMARY KEY,
  garage_id UUID NOT NULL REFERENCES garages(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  admin_id UUID NOT NULL REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  verified BOOLEAN NOT NULL,
  reviewed_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX garage_reviews_garage_id_id_idx
  ON garage_reviews(garage_id, id);

COMMIT;
