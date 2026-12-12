import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

// URL 页码从 1 开始，GraphQL 的 skip 必须是非负的 32 位整数。
export function pageOffset(page: string | string[] | undefined, take: number) {
  if (typeof page !== "string" || !/^[1-9]\d*$/.test(page)) return 0;
  const skip = (Number(page) - 1) * take;
  return skip <= 2_147_483_647 ? skip : 0;
}

export function Pagination({
  total,
  skip,
  take,
  href,
  label = "Pagination",
}: {
  total: number;
  skip: number;
  take: number;
  href: (skip: number) => string;
  label?: string;
}) {
  if (skip === 0 && total <= take) return null;
  if (skip >= total) {
    return (
      <nav aria-label={label}>
        <Link className="button button-secondary button-sm" href={href(0)}>
          <ChevronLeft aria-hidden="true" /> Back to first page
        </Link>
      </nav>
    );
  }
  const end = Math.min(total, skip + take);
  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-end gap-3 text-sm"
    >
      {skip > 0 && (
        <Link
          className="button button-secondary button-sm"
          href={href(Math.max(0, skip - take))}
        >
          <ChevronLeft aria-hidden="true" /> Previous
        </Link>
      )}
      <span className="muted tabular-nums">
        {skip + 1}–{end} of {total}
      </span>
      {end < total && (
        <Link className="button button-secondary button-sm" href={href(end)}>
          Next <ChevronRight aria-hidden="true" />
        </Link>
      )}
    </nav>
  );
}
