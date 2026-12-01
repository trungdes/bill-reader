import type { BillStatus as Status } from "../api.ts";

// Confirmed bills show no badge: that is the normal state. Drafts are marked in highlighter
// yellow, the colour the app uses for anything nobody has checked yet.
export function BillStatus({ status }: { status: Status }) {
  if (status === "CONFIRMED") return null;
  if (status === "FAILED") {
    return (
      <span className="shrink-0 whitespace-nowrap rounded-sm bg-error/10 px-1.5 py-0.5 text-xs font-semibold text-error">
        Text not read
      </span>
    );
  }
  return (
    <span className="shrink-0 whitespace-nowrap rounded-sm bg-highlight px-1.5 py-0.5 text-xs font-semibold text-ink">
      Needs review
    </span>
  );
}
