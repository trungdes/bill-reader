import { useEffect, useState } from "react";
import { api } from "./api.ts";

type State<T> = { data: T | null; error: Error | null; loading: boolean };

// Loads `path` when the page opens (and again if the path changes).
export function useApi<T>(path: string): State<T> {
  const [state, setState] = useState<State<T>>({ data: null, error: null, loading: true });

  useEffect(() => {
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
