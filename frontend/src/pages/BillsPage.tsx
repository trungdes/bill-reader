import { Link } from "react-router";
import type { Bill } from "../api.ts";
import { BillStatus } from "../components/BillStatus.tsx";
import { formatDate, formatMoney, isDraft } from "../format.ts";
import { useApi } from "../useApi.ts";

export function BillsPage() {
  const { data: bills, error, loading } = useApi<Bill[]>("/bills");

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Bills</h1>
        <div className="flex items-center gap-6">
          <Link to="/bills/new" className="link text-sm">
            Add a bill by hand
          </Link>
          <Link to="/upload" className="btn-primary">
            Upload receipt
          </Link>
        </div>
      </div>

      {loading && <p className="mt-8 text-muted">Loading your bills…</p>}

      {error && (
        <p role="alert" className="mt-8 text-error">
          Could not load your bills ({error.message}). Reload the page to try again.
        </p>
      )}

      {bills && bills.length === 0 && (
        <div className="mt-12 max-w-md">
          <p className="text-lg font-semibold">No bills yet</p>
          <p className="mt-2 text-muted">
            Upload a photo or PDF of a receipt. Bill Reader reads the shop, date and total, and
            you check them before the bill is saved.
          </p>
        </div>
      )}

      {bills && bills.length > 0 && <BillSections bills={bills} />}
    </>
  );
}

function BillSections({ bills }: { bills: Bill[] }) {
  const drafts = bills.filter((bill) => isDraft(bill.status));
  const confirmed = bills.filter((bill) => !isDraft(bill.status));

  return (
    <>
      {drafts.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">To review</h2>
          <p className="mt-1 text-sm text-muted">
            Drafts from uploaded receipts. They count toward your spending once you confirm them.
          </p>
          <BillList bills={drafts} />
        </section>
      )}

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Confirmed</h2>
        {confirmed.length === 0 ? (
          <p className="mt-1 text-sm text-muted">No confirmed bills yet.</p>
        ) : (
          <BillList bills={confirmed} />
        )}
      </section>
    </>
  );
}

// One row per bill. On a phone: shop and total on the first line, date below.
// From the `sm` breakpoint: date | shop | category | total, in aligned columns.
function BillList({ bills }: { bills: Bill[] }) {
  return (
    <ul className="mt-4 divide-y divide-line border-y border-line bg-white">
      {bills.map((bill) => (
        <li key={bill.id}>
          <Link
            to={isDraft(bill.status) ? `/bills/${bill.id}/review` : `/bills/${bill.id}`}
            className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-0.5 px-4 py-3 hover:bg-paper sm:grid-cols-[7.5rem_1fr_10rem_10rem]"
          >
            <span className="flex min-w-0 items-baseline gap-2 font-medium sm:col-start-2 sm:row-start-1">
              <span className="truncate">{bill.merchantName ?? "Unnamed shop"}</span>
              <BillStatus status={bill.status} />
            </span>
            <span className="text-right font-semibold tabular-nums sm:col-start-4 sm:row-start-1">
              {formatMoney(bill.totalAmount, bill.currency)}
            </span>
            <span className="text-sm text-muted tabular-nums sm:col-start-1 sm:row-start-1">
              {formatDate(bill.billDate)}
            </span>
            <span className="hidden truncate text-sm text-muted sm:col-start-3 sm:row-start-1 sm:block">
              {bill.category?.name}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
