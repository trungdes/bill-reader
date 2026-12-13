import { Link, useSearchParams } from "react-router";
import { formatMoney } from "../format.ts";
import { useApi } from "../useApi.ts";

type CategoryTotal = { categoryId: number | null; name: string; total: string; billCount: number };
type CurrencyTotal = { currency: string; total: string; billCount: number; byCategory: CategoryTotal[] };
type TrendRow = { month: string; currency: string; total: string; billCount: number };
type Summary = { month: string; totals: CurrencyTotal[]; trendMonths: string[]; trend: TrendRow[] };

const currentMonth = () => new Date().toISOString().slice(0, 7);

function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

function monthName(month: string, style: "long" | "short" = "long"): string {
  return new Intl.DateTimeFormat("en-GB", {
    month: style,
    year: style === "long" ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

// Link to the bill list showing what makes up one bar: that category, that month, confirmed.
function billsLink(month: string, categoryId: number): string {
  const [year, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const params = new URLSearchParams({
    categoryId: String(categoryId),
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, "0")}`,
    status: "confirmed",
  });
  return `/bills?${params}`;
}

export function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const month = params.get("month") ?? currentMonth();
  const { data, error, loading } = useApi<Summary>(`/dashboard/summary?month=${month}`);
  const goTo = (next: string) => setParams(next === currentMonth() ? {} : { month: next });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Spending in {monthName(month)}</h1>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => goTo(shiftMonth(month, -1))} className="link px-2 py-1 text-sm">
            Previous month
          </button>
          <label className="sr-only" htmlFor="dashboard-month">
            Month
          </label>
          <input
            id="dashboard-month"
            type="month"
            value={month}
            onChange={(e) => e.target.value && goTo(e.target.value)}
            className="input w-auto py-1.5"
          />
          <button type="button" onClick={() => goTo(shiftMonth(month, 1))} className="link px-2 py-1 text-sm">
            Next month
          </button>
        </div>
      </div>
      <p className="mt-2 text-sm text-muted">
        Confirmed bills only. Receipts waiting for review count once you confirm them.
      </p>

      {loading && <p className="mt-8 text-muted">Loading…</p>}
      {error && (
        <p role="alert" className="mt-8 text-error">
          Could not load the summary ({error.message}).
        </p>
      )}

      {data && data.totals.length === 0 && (
        <div className="mt-12 max-w-md">
          <p className="text-lg font-semibold">No confirmed bills in {monthName(month)}</p>
          <p className="mt-2 text-muted">
            Pick another month, or{" "}
            <Link to="/bills?status=draft" className="link">
              check the bills waiting for review
            </Link>
            .
          </p>
        </div>
      )}

      {/* One section per currency: amounts in different currencies are never added up. */}
      {data?.totals.map((total) => (
        <CurrencySection
          key={total.currency}
          month={month}
          total={total}
          trendMonths={data.trendMonths}
          trend={data.trend.filter((row) => row.currency === total.currency)}
        />
      ))}
    </>
  );
}

type SectionProps = { month: string; total: CurrencyTotal; trendMonths: string[]; trend: TrendRow[] };

function CurrencySection({ month, total, trendMonths, trend }: SectionProps) {
  return (
    <section className="mt-10 border-t border-line pt-8" aria-labelledby={`total-${total.currency}`}>
      <p id={`total-${total.currency}`} className="text-sm font-medium text-muted">
        Total in {total.currency}
      </p>
      <p className="mt-1 text-5xl font-semibold tracking-tight tabular-nums">
        {formatMoney(total.total, total.currency)}
      </p>
      <p className="mt-1 text-sm text-muted">
        {total.billCount} {total.billCount === 1 ? "bill" : "bills"}
      </p>

      <div className="mt-10 grid gap-12 lg:grid-cols-2">
        <CategoryBars month={month} total={total} />
        <TrendColumns month={month} currency={total.currency} trendMonths={trendMonths} trend={trend} />
      </div>
    </section>
  );
}

// Horizontal bars, largest first. One series, so one colour and no legend: each bar is named
// by its row label and carries its value at the end.
function CategoryBars({ month, total }: { month: string; total: CurrencyTotal }) {
  const max = Math.max(...total.byCategory.map((c) => Number(c.total)));
  return (
    <div>
      <h2 className="text-lg font-semibold">By category</h2>
      <ul className="mt-4 space-y-3">
        {total.byCategory.map((category) => {
          // Number() only sizes the bar on screen; the amount shown is the exact string.
          const width = max > 0 ? (Number(category.total) / max) * 100 : 0;
          const row = (
            <>
              <span className="flex items-baseline justify-between gap-4 text-sm">
                <span className="font-medium">{category.name}</span>
                <span className="tabular-nums">
                  {formatMoney(category.total, total.currency)}
                  <span className="ml-2 text-muted">
                    {category.billCount} {category.billCount === 1 ? "bill" : "bills"}
                  </span>
                </span>
              </span>
              <span className="mt-1.5 block h-2.5 rounded-sm bg-line/60">
                <span className="block h-full rounded-sm bg-stamp" style={{ width: `${Math.max(width, 1)}%` }} />
              </span>
            </>
          );
          return (
            <li key={category.categoryId ?? "none"}>
              {category.categoryId === null ? (
                <div>{row}</div>
              ) : (
                <Link
                  to={billsLink(month, category.categoryId)}
                  className="-mx-2 block rounded-md px-2 py-1 hover:bg-white"
                  title={`Show the ${category.name} bills of ${monthName(month)}`}
                >
                  {row}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type TrendProps = { month: string; currency: string; trendMonths: string[]; trend: TrendRow[] };

// Six columns, one per month, on one axis starting at zero. The selected month is solid and
// labelled; the others are lighter and show their value on hover or keyboard focus.
function TrendColumns({ month, currency, trendMonths, trend }: TrendProps) {
  const byMonth = new Map(trend.map((row) => [row.month, row]));
  const max = Math.max(0, ...trend.map((row) => Number(row.total)));

  return (
    <div>
      <h2 className="text-lg font-semibold">Last 6 months</h2>
      <div className="mt-4 flex h-48 items-end gap-3 border-b border-line">
        {trendMonths.map((m) => {
          const row = byMonth.get(m);
          const value = row ? formatMoney(row.total, currency) : formatMoney("0", currency);
          const height = row && max > 0 ? (Number(row.total) / max) * 100 : 0;
          const selected = m === month;
          return (
            <div
              key={m}
              tabIndex={0}
              aria-label={`${monthName(m)}: ${value}`}
              className="group relative flex h-full flex-1 flex-col justify-end outline-offset-4"
            >
              <span
                className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-semibold tabular-nums ${
                  selected ? "" : "hidden group-hover:block group-focus-visible:block"
                }`}
                style={{ bottom: `calc(${height}% + 0.375rem)` }}
              >
                {value}
              </span>
              <span
                className={`block rounded-t-sm ${selected ? "bg-stamp" : "bg-stamp/35 group-hover:bg-stamp/60"}`}
                style={{ height: `${row ? Math.max(height, 1.5) : 0}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-3 text-xs text-muted">
        {trendMonths.map((m) => (
          <span key={m} className={`flex-1 text-center ${m === month ? "font-semibold text-ink" : ""}`}>
            {monthName(m, "short")}
          </span>
        ))}
      </div>

      <details className="mt-4 text-sm">
        <summary className="link cursor-pointer">View as table</summary>
        <table className="mt-2 w-full max-w-sm tabular-nums">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 font-medium">Month</th>
              <th className="py-1 text-right font-medium">Total</th>
              <th className="py-1 text-right font-medium">Bills</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {trendMonths.map((m) => {
              const row = byMonth.get(m);
              return (
                <tr key={m}>
                  <td className="py-1">{monthName(m)}</td>
                  <td className="py-1 text-right">{formatMoney(row?.total ?? "0", currency)}</td>
                  <td className="py-1 text-right">{row?.billCount ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </details>
    </div>
  );
}
