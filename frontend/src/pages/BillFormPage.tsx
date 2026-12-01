import { useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { api, ApiError, type Bill } from "../api.ts";
import { isDraft } from "../format.ts";
import { useApi } from "../useApi.ts";

// One form, three uses:
// - review: check an OCR draft, then confirm it (POST /api/bills/:id/confirm)
// - new:    enter a bill by hand            (POST /api/bills)
// - edit:   change a confirmed bill          (PATCH /api/bills/:id)
type Mode = "review" | "new" | "edit";

type Category = { id: number; name: string };

const CURRENCIES = ["VND", "USD", "EUR", "IDR", "JPY", "SGD", "THB"];

// The form keeps every value as a string, exactly as typed. Amounts are sent as strings too,
// so nothing is rounded on the way to the database.
type ItemRow = { key: string; itemName: string; quantity: string; unitPrice: string; lineTotal: string };
type FormValues = {
  merchantName: string;
  billDate: string;
  totalAmount: string;
  currency: string;
  categoryId: string; // "" means no category
  items: ItemRow[];
};
type FieldName = Exclude<keyof FormValues, "items">;

const emptyItem = (): ItemRow => ({
  key: crypto.randomUUID(),
  itemName: "",
  quantity: "",
  unitPrice: "",
  lineTotal: "",
});

function valuesFromBill(bill: Bill | null): FormValues {
  return {
    merchantName: bill?.merchantName ?? "",
    billDate: bill?.billDate ?? "",
    totalAmount: bill?.totalAmount ?? "",
    currency: bill?.currency ?? (bill ? "" : "VND"),
    categoryId: bill?.categoryId?.toString() ?? "",
    items: (bill?.items ?? []).map((item) => ({
      key: item.id,
      itemName: item.itemName,
      quantity: item.quantity ?? "",
      unitPrice: item.unitPrice ?? "",
      lineTotal: item.lineTotal ?? "",
    })),
  };
}

function toRequestBody(values: FormValues) {
  const orNull = (value: string) => (value.trim() === "" ? null : value.trim());
  return {
    merchantName: values.merchantName,
    billDate: values.billDate,
    totalAmount: values.totalAmount.trim(),
    currency: values.currency,
    categoryId: values.categoryId ? Number(values.categoryId) : null,
    items: values.items
      // A row left completely empty is ignored; a row with only a price still needs a name.
      .filter((row) => [row.itemName, row.quantity, row.unitPrice, row.lineTotal].some((v) => v.trim()))
      .map((row) => ({
        itemName: row.itemName,
        quantity: orNull(row.quantity),
        unitPrice: orNull(row.unitPrice),
        lineTotal: orNull(row.lineTotal),
      })),
  };
}

export function BillFormPage({ mode }: { mode: Mode }) {
  const { id } = useParams();
  const categories = useApi<Category[]>("/categories");
  const bill = useApi<Bill>(mode === "new" ? null : `/bills/${id}`); // a new bill loads nothing

  if (categories.loading || bill.loading) return <p className="text-muted">Loading…</p>;
  const loadError = categories.error ?? bill.error;
  if (loadError) {
    const notFound = loadError instanceof ApiError && loadError.status === 404;
    return (
      <div role="alert">
        <p className="text-error">
          {notFound ? "This bill does not exist." : `Could not load the form (${loadError.message}).`}
        </p>
        <Link to="/bills" className="link mt-4 inline-block">
          Back to bills
        </Link>
      </div>
    );
  }

  const existing = bill.data;
  // Send each bill to the right form: drafts are reviewed, confirmed bills are edited.
  if (existing && mode === "review" && !isDraft(existing.status)) {
    return <Navigate to={`/bills/${existing.id}/edit`} replace />;
  }
  if (existing && mode === "edit" && isDraft(existing.status)) {
    return <Navigate to={`/bills/${existing.id}/review`} replace />;
  }

  return (
    <BillForm
      key={existing?.id ?? "new"}
      mode={mode}
      bill={existing}
      categories={categories.data ?? []}
    />
  );
}

type BillFormProps = { mode: Mode; bill: Bill | null; categories: Category[] };

function BillForm({ mode, bill, categories }: BillFormProps) {
  const navigate = useNavigate();
  const [initial] = useState(() => valuesFromBill(bill));
  const [values, setValues] = useState<FormValues>(initial);
  // Fields the user has changed. In review mode, OCR suggestions stay highlighted until then.
  const [edited, setEdited] = useState<Set<string>>(new Set());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isSuggestion = (field: FieldName) =>
    mode === "review" && initial[field] !== "" && !edited.has(field);
  const anySuggestion = (["merchantName", "billDate", "totalAmount", "currency"] as const).some(
    isSuggestion,
  );

  function setField(field: FieldName, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setEdited((current) => new Set(current).add(field));
  }

  function setItem(key: string, field: keyof Omit<ItemRow, "key">, value: string) {
    setValues((current) => ({
      ...current,
      items: current.items.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const body = toRequestBody(values);
    try {
      const saved =
        mode === "new"
          ? await api<Bill>("/bills", { body })
          : mode === "review"
            ? await api<Bill>(`/bills/${bill!.id}/confirm`, { body })
            : await api<Bill>(`/bills/${bill!.id}`, { method: "PATCH", body });
      navigate(`/bills/${saved.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        setError(
          Object.keys(err.fields).length > 0 ? "Some fields need fixing. Each problem is shown next to its field." : err.message,
        );
      } else {
        setError("Could not reach the server. Your changes are still here; try again.");
      }
      setSaving(false);
    }
  }

  const title = { review: "Check this receipt", new: "Add a bill", edit: "Edit bill" }[mode];
  const submitLabel = { review: "Confirm bill", new: "Save bill", edit: "Save changes" }[mode];
  const cancelTo = bill ? `/bills/${bill.id}` : "/bills";

  return (
    <div className={bill?.hasFile ? "grid gap-10 lg:grid-cols-[minmax(0,24rem)_1fr]" : "max-w-2xl"}>
      {bill?.hasFile && (
        <figure className="lg:sticky lg:top-6 lg:self-start">
          <img
            src={`/api/bills/${bill.id}/file`}
            alt="Original receipt"
            className="w-full rounded-md border border-line bg-white"
          />
          <figcaption className="mt-2 text-sm">
            <a href={`/api/bills/${bill.id}/file`} target="_blank" rel="noreferrer" className="link">
              Open the original file
            </a>
          </figcaption>
        </figure>
      )}

      <form onSubmit={handleSubmit} noValidate className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {mode === "review" && (
          <p className="mt-2 text-muted">
            {bill?.status === "FAILED"
              ? "The text on this receipt could not be read. Fill in the details from the photo."
              : anySuggestion
                ? "Values in yellow were read from the receipt. Compare each one with the photo, then confirm."
                : "All values have been checked. Confirm the bill to count it in your spending."}
          </p>
        )}

        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          <Field label="Shop" errors={fieldErrors.merchantName} suggested={isSuggestion("merchantName")} wide>
            {(props) => (
              <input
                {...props}
                value={values.merchantName}
                onChange={(e) => setField("merchantName", e.target.value)}
                autoComplete="off"
              />
            )}
          </Field>
          <Field label="Date" errors={fieldErrors.billDate} suggested={isSuggestion("billDate")}>
            {(props) => (
              <input
                {...props}
                type="date"
                value={values.billDate}
                onChange={(e) => setField("billDate", e.target.value)}
              />
            )}
          </Field>
          <Field label="Category" errors={fieldErrors.categoryId}>
            {(props) => (
              <select {...props} value={values.categoryId} onChange={(e) => setField("categoryId", e.target.value)}>
                <option value="">No category</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field
            label="Total"
            hint="Digits, with a point for decimals: 93000 or 12.50"
            errors={fieldErrors.totalAmount}
            suggested={isSuggestion("totalAmount")}
          >
            {(props) => (
              <input
                {...props}
                inputMode="decimal"
                value={values.totalAmount}
                onChange={(e) => setField("totalAmount", e.target.value)}
                className={`${props.className} tabular-nums`}
              />
            )}
          </Field>
          <Field label="Currency" errors={fieldErrors.currency} suggested={isSuggestion("currency")}>
            {(props) => (
              <select {...props} value={values.currency} onChange={(e) => setField("currency", e.target.value)}>
                <option value="">Choose…</option>
                {[...new Set([...CURRENCIES, initial.currency].filter(Boolean))].map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>

        <ItemsEditor
          rows={values.items}
          error={fieldErrors.items}
          onChange={setItem}
          onAdd={() => setValues((current) => ({ ...current, items: [...current.items, emptyItem()] }))}
          onRemove={(key) =>
            setValues((current) => ({ ...current, items: current.items.filter((row) => row.key !== key) }))
          }
        />

        {error && (
          <p role="alert" className="mt-6 text-sm text-error">
            {error}
          </p>
        )}

        <div className="mt-8 flex flex-wrap items-center gap-6 border-t border-line pt-6">
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? "Saving…" : submitLabel}
          </button>
          <Link to={cancelTo} className="link text-sm">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

type ControlProps = {
  id: string;
  className: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

type FieldProps = {
  label: string;
  hint?: string;
  errors?: string[];
  suggested?: boolean; // an OCR value nobody has checked yet: shown in highlighter yellow
  wide?: boolean;
  children: (props: ControlProps) => ReactNode;
};

function Field({ label, hint, errors, suggested, wide, children }: FieldProps) {
  const id = `bill-${label.toLowerCase()}`;
  const note = errors?.join(" ") ?? hint;
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <label htmlFor={id} className="flex items-baseline gap-2 text-sm font-medium">
        {label}
        {suggested && <span className="text-xs font-normal text-muted">read from receipt</span>}
      </label>
      {children({
        id,
        className: `input mt-1.5 ${suggested ? "bg-highlight/35 border-highlight" : ""}`,
        "aria-invalid": errors ? true : undefined,
        "aria-describedby": note ? `${id}-note` : undefined,
      })}
      {note && (
        <p id={`${id}-note`} className={`mt-1.5 text-sm ${errors ? "text-error" : "text-muted"}`}>
          {note}
        </p>
      )}
    </div>
  );
}

type ItemsEditorProps = {
  rows: ItemRow[];
  error?: string[];
  onChange: (key: string, field: keyof Omit<ItemRow, "key">, value: string) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
};

function ItemsEditor({ rows, error, onChange, onAdd, onRemove }: ItemsEditorProps) {
  const columns = [
    { field: "itemName", label: "Item", className: "" },
    { field: "quantity", label: "Qty", className: "tabular-nums" },
    { field: "unitPrice", label: "Price", className: "tabular-nums" },
    { field: "lineTotal", label: "Amount", className: "tabular-nums" },
  ] as const;

  return (
    <fieldset className="mt-10">
      <legend className="text-lg font-semibold">Items</legend>
      <p className="mt-1 text-sm text-muted">Optional. Rows stay in the order you enter them.</p>

      {rows.length > 0 && (
        <div className="mt-4 space-y-3">
          {rows.map((row, index) => (
            <div
              key={row.key}
              className="grid grid-cols-3 gap-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_7rem_7rem_auto] sm:items-end"
            >
              {columns.map(({ field, label, className }) => (
                <label
                  key={field}
                  className={`text-xs text-muted ${field === "itemName" ? "col-span-3 sm:col-span-1" : ""}`}
                >
                  <span className={index === 0 ? "" : "sm:sr-only"}>{label}</span>
                  <input
                    value={row[field]}
                    onChange={(e) => onChange(row.key, field, e.target.value)}
                    inputMode={field === "itemName" ? undefined : "decimal"}
                    aria-label={`${label}, row ${index + 1}`}
                    className={`input mt-1 text-sm text-ink ${className}`}
                  />
                </label>
              ))}
              <button
                type="button"
                onClick={() => onRemove(row.key)}
                className="col-span-3 justify-self-start py-2 text-sm text-error hover:underline sm:col-span-1"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-error">
          Items: {error.join(" ")}
        </p>
      )}

      <button type="button" onClick={onAdd} className="link mt-4 text-sm">
        Add an item
      </button>
    </fieldset>
  );
}
