import { useEffect, useMemo, useState, type DragEvent } from "react";
import { useNavigate } from "react-router";
import { api, ApiError, type Bill } from "../api.ts";

const MAX_BYTES = 10 * 1024 * 1024; // same limit as the backend
const ACCEPTED = ["image/jpeg", "image/png", "application/pdf"];

// Quick checks so the user gets an answer before a 10 MB upload. The backend checks the real
// file content again; these checks are only for convenience.
function checkFile(file: File): string | null {
  if (!ACCEPTED.includes(file.type)) return "Choose a JPG, PNG or PDF file.";
  if (file.size > MAX_BYTES) return "This file is larger than 10 MB. Choose a smaller photo or PDF.";
  if (file.size === 0) return "This file is empty.";
  return null;
}

function uploadErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 413) return "This file is larger than 10 MB. Choose a smaller photo or PDF.";
    if (err.status === 415) return "This file is not a JPG, PNG or PDF, even if its name says so.";
    if (err.status === 401) return "Your session has ended. Sign in again, then upload the file.";
    return err.message;
  }
  return "Could not reach the server. Check your connection and try again.";
}

export function UploadPage() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null); // upload start, null when idle
  const [now, setNow] = useState(() => Date.now());
  const uploading = startedAt !== null;

  // Preview of an image: a temporary local URL, released when another file is chosen.
  const preview = useMemo(
    () => (file && file.type !== "application/pdf" ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  // Tick every second while the receipt is being read, so a long wait does not look frozen.
  useEffect(() => {
    if (!uploading) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [uploading]);
  const seconds = startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1000));

  function choose(candidate: File | undefined) {
    if (!candidate) return;
    const problem = checkFile(candidate);
    setError(problem);
    setFile(problem ? null : candidate);
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files[0]);
  }

  async function handleUpload() {
    if (!file) return;
    setStartedAt(Date.now());
    setNow(Date.now());
    setError(null);
    try {
      const bill = await api<Bill>("/bills/upload", { file });
      navigate(`/bills/${bill.id}`);
    } catch (err) {
      setError(uploadErrorMessage(err));
      setStartedAt(null);
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight">Upload a receipt</h1>
      <p className="mt-2 text-muted">
        Bill Reader reads the shop, date and total from the receipt. You check them before the bill
        is saved.
      </p>

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        // The real file input is visually hidden; show its keyboard focus on the drop zone.
        className={`mt-8 block cursor-pointer rounded-md border-2 border-dashed px-6 py-10 text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-stamp ${
          dragging ? "border-stamp bg-stamp/5" : "border-line bg-white hover:border-muted"
        } ${uploading ? "pointer-events-none opacity-60" : ""}`}
      >
        <input
          type="file"
          accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
          className="sr-only"
          disabled={uploading}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = ""; // choosing the same file again still triggers a change
          }}
        />
        <span className="font-semibold text-stamp">Choose a file</span> or drag it here
        <span className="mt-1 block text-sm text-muted">JPG, PNG or PDF, up to 10 MB</span>
      </label>

      {error && (
        <p role="alert" className="mt-4 text-sm text-error">
          {error}
        </p>
      )}

      {file && (
        <div className="mt-8 flex flex-col gap-6 sm:flex-row sm:items-start">
          {preview ? (
            <img
              src={preview}
              alt="Selected receipt"
              className="max-h-80 w-full rounded-md border border-line bg-white object-contain sm:w-56"
            />
          ) : (
            <p className="rounded-md border border-line bg-white px-4 py-6 text-sm sm:w-56">
              PDF document
            </p>
          )}
          <div className="min-w-0">
            <p className="truncate font-medium">{file.name}</p>
            <p className="text-sm text-muted">
              {file.size < 1024 * 1024
                ? `${Math.ceil(file.size / 1024)} KB`
                : `${(file.size / 1024 / 1024).toFixed(1)} MB`}
            </p>
            <button
              type="button"
              onClick={handleUpload}
              disabled={uploading}
              className="btn-primary mt-4"
            >
              {uploading ? "Reading receipt…" : "Read receipt"}
            </button>
            {uploading && (
              <p className="mt-3 text-sm text-muted" aria-live="polite">
                Reading the text usually takes 5 to 15 seconds ({seconds} s so far).
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
