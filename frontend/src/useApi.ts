import { useEffect, useState } from "react";
import { api } from "./api.ts";

type State<T> = { data: T | null; error: Error | null; loading: boolean };

// Loads `path` when the page opens (and again if the path changes). `null` loads nothing.
export function useApi<T>(path: string | null): State<T> {
  const [state, setState] = useState<State<T>>({ data: null, error: null, loading: path !== null });

  useEffect(() => {
    if (path === null) return;
    // Ignore a late answer if the user has already moved to another page.
    let cancelled = false;
    api<T>(path)
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      .catch((error: Error) => !cancelled && setState({ data: null, error, loading: false }));
    return () => {
      cancelled = true;
    };
  }, [path]);

  return state;
}
