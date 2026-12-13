import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import type { Bill, Category } from "../api.ts";
import { BillStatus } from "../components/BillStatus.tsx";
import { formatDate, formatMoney, isDraft } from "../format.ts";
import { useApi } from "../useApi.ts";

const FILTERS = ["q", "from", "to", "categoryId", "status"] as const;

export function BillsPage() {
  // Filters live in the URL (/bills?q=pho&status=draft), so Back and shared links keep them.
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const { data: bills, error, loading } = useApi<Bill[]>(`/bills${query ? `?${query}` : ""}`);
  const filtered = query !== "";

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Bills</h1>
        <div className="flex flex-wrap items-center gap-6">
          {/* A plain link: the browser downloads the file and sends the session cookie itself.
              The export uses the filters shown below and leaves out drafts. */}
          <a
            href={`/api/bills/export${query ? `?${query}` : ""}`}
            className="link text-sm"
            title="Confirmed bills that match the filters"
          >
            Export CSV
          </a>
          <Link to="/bills/new" className="link text-sm">
            Add a bill by hand
          </Link>
          <Link to="/upload" className="btn-primary">
            Upload receipt
          </Link>
        </div>
      </div>

      <FilterBar key={query} params={params} onApply={setParams} />

      {loading && <p className="mt-8 text-muted">Loading your bills…</p>}

      {error && (
        <p role="alert" className="mt-8 text-error">
          Could not load your bills ({error.message}). Reload the page to try again.
        </p>
      )}

      {bills && bills.length === 0 && filtered && (
        <div className="mt-12 max-w-md">
          <p className="text-lg font-semibold">No bills match these filters</p>
          <button type="button" onClick={() => setParams({})} className="link mt-2">
            Clear the filters
          </button>
        </div>
      )}

      {bills && bills.length === 0 && !filtered && (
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

type FilterBarProps = {
  params: URLSearchParams;
  onApply: (params: URLSearchParams) => void;
};

// A plain form: the fields start from the URL, and "Filter" writes the non-empty ones back.
// `key={query}` on the bar resets the fields whenever the URL changes (Back, Clear).
function FilterBar({ params, onApply }: FilterBarProps) {
  const categories = useApi<Category[]>("/categories");
  const active = FILTERS.some((name) => params.get(name));

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value.trim()) next.set(name, value.trim());
    }
    onApply(next);
  }

  const label = "block text-xs font-medium text-muted";
  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      className="mt-6 grid grid-cols-2 items-end gap-3 border-y border-line py-4 sm:grid-cols-[minmax(0,1fr)_9.5rem_9.5rem_10rem_9rem_auto]"
    >
      <label className={`${label} col-span-2 sm:col-span-1`}>
        Shop
        <input name="q" defaultValue={params.get("q") ?? ""} placeholder="Search by shop name" className="input mt-1" />
      </label>
      <label className={label}>
        From
        <input name="from" type="date" defaultValue={params.get("from") ?? ""} className="input mt-1" />
      </label>
      <label className={label}>
        To
        <input name="to" type="date" defaultValue={params.get("to") ?? ""} className="input mt-1" />
      </label>
      <label className={label}>
        Category
        {/* Remounted once the categories arrive: a default value only sticks when its option exists. */}
        <select
          key={categories.data ? "loaded" : "loading"}
          name="categoryId"
          defaultValue={params.get("categoryId") ?? ""}
          className="input mt-1"
        >
          <option value="">All</option>
          {categories.data?.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Status
        <select name="status" defaultValue={params.get("status") ?? ""} className="input mt-1">
          <option value="">All</option>
          <option value="draft">To review</option>
          <option value="confirmed">Confirmed</option>
        </select>
      </label>
      <div className="col-span-2 flex items-center gap-4 sm:col-span-1">
        <button type="submit" className="btn-primary">
          Filter
        </button>
        {active && (
          <button type="button" onClick={() => onApply(new URLSearchParams())} className="link text-sm">
            Clear
          </button>
        )}
      </div>
    </form>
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
