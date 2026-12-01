import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, ApiError, type Bill } from "../api.ts";
import { BillStatus } from "../components/BillStatus.tsx";
import { formatDate, formatMoney, isDraft } from "../format.ts";
import { useApi } from "../useApi.ts";

export function BillDetailPage() {
  const { id } = useParams();
  const { data: bill, error, loading } = useApi<Bill>(`/bills/${id}`);

  if (loading) return <p className="text-muted">Loading bill…</p>;
  if (error) {
    // The API answers 404 both for a missing bill and for someone else's bill.
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div role="alert">
        <p className="text-error">
          {notFound ? "This bill does not exist." : `Could not load this bill (${error.message}).`}
        </p>
        <Link to="/bills" className="link mt-4 inline-block">
          Back to bills
        </Link>
      </div>
    );
  }
  return bill && <BillDetail bill={bill} />;
}

function BillDetail({ bill }: { bill: Bill }) {
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const fileUrl = `/api/bills/${bill.id}/file`;
  const items = bill.items ?? [];

  async function handleDelete() {
    if (!window.confirm("Delete this bill and its receipt file? This cannot be undone.")) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/bills/${bill.id}`, { method: "DELETE" });
      navigate("/bills", { replace: true });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Could not delete the bill.");
      setDeleting(false);
    }
  }

  return (
    <>
      <Link to="/bills" className="link text-sm">
        Back to bills
      </Link>

      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,22rem)_1fr]">
        {bill.hasFile && (
          <figure className="lg:row-span-2">
            {imageFailed ? (
              <p className="rounded-md border border-line bg-white p-6 text-sm text-muted">
                This receipt is a PDF or cannot be shown here.
              </p>
            ) : (
              <img
                src={fileUrl}
                alt="Original receipt"
                onError={() => setImageFailed(true)}
                className="w-full rounded-md border border-line bg-white"
              />
            )}
            <figcaption className="mt-2 text-sm">
              <a href={fileUrl} target="_blank" rel="noreferrer" className="link">
                Open the original file
              </a>
            </figcaption>
          </figure>
        )}

        <div>
          {isDraft(bill.status) && (
            <p className="mb-6 border-l-4 border-highlight bg-white px-4 py-3 text-sm">
              {bill.status === "FAILED"
                ? "The text on this receipt could not be read. Fill in the details by hand before it counts."
                : "These details were read from the receipt and nobody has checked them yet. Confirm them before the bill counts."}
            </p>
          )}

          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">
              {bill.merchantName ?? "Unnamed shop"}
            </h1>
            <BillStatus status={bill.status} />
          </div>
          <p className="mt-1 text-muted">
            {formatDate(bill.billDate)}
            {bill.category && <> in {bill.category.name}</>}
          </p>
          <p className="mt-6 text-4xl font-semibold tracking-tight tabular-nums">
            {formatMoney(bill.totalAmount, bill.currency)}
          </p>

          {items.length > 0 && (
            <table className="mt-8 w-full max-w-xl text-sm">
              <thead className="border-b border-line text-left text-muted">
                <tr>
                  <th className="py-2 font-medium">Item</th>
                  <th className="py-2 text-right font-medium">Qty</th>
                  <th className="py-2 text-right font-medium">Price</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 pr-4">{item.itemName}</td>
                    <td className="py-2 text-right">{item.quantity ?? ""}</td>
                    <td className="py-2 text-right">{formatMoney(item.unitPrice, bill.currency)}</td>
                    <td className="py-2 text-right">{formatMoney(item.lineTotal, bill.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="mt-10 flex flex-wrap items-center gap-6 border-t border-line pt-6">
            {isDraft(bill.status) ? (
              <Link to={`/bills/${bill.id}/review`} className="btn-primary">
                Check and confirm
              </Link>
            ) : (
              <Link to={`/bills/${bill.id}/edit`} className="link text-sm">
                Edit bill
              </Link>
            )}
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="text-sm font-medium text-error hover:underline disabled:opacity-60"
            >
              {deleting ? "Deleting…" : "Delete bill"}
            </button>
            {deleteError && (
              <p role="alert" className="w-full text-sm text-error">
                {deleteError}
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
