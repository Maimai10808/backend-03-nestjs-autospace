import assert from "node:assert/strict";
import { db } from "./isolated-db.mjs";

// 专用测试库中取前后差值。统计整次 HTTP 的 SELECT，包括认证，排除统计查询本身。
const reads = () =>
  Number(
    db(`
  SELECT COALESCE(sum(calls),0) FROM pg_stat_statements
  WHERE dbid = (SELECT oid FROM pg_database WHERE datname=current_database())
    AND toplevel AND query ILIKE 'SELECT %'
    AND query NOT ILIKE '%pg_stat_statements%';`),
  );

export async function compareQueryCounts(fetchPage, label) {
  const totals = [];
  for (const take of [1, 10]) {
    const before = reads();
    const result = await fetchPage(take);
    const count = reads() - before;
    assert.equal(result.items.length, take);
    assert(result.items.every((b) => b.garageName && b.timeline.length >= 1));
    assert(count > 0);
    totals.push(count);
  }
  console.log("Measured", label, "SELECTs (1 row, 10 rows):", totals);
  assert.equal(totals[0], totals[1], "per-row SQL growth");
  console.log(
    "PASS same SELECT count for one and ten bookings with nested fields",
  );
}
