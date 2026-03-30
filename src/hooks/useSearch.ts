import { useState, useEffect } from "preact/hooks";
import { searchPackages, exactMatch as checkExactMatch } from "../db.ts";
import type { PackageSummary } from "../types.ts";

interface SearchState {
  results: PackageSummary[];
  loading: boolean;
  exact: string | null;
}

export function useSearch(query: string): SearchState {
  const [results, setResults] = useState<PackageSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [exact, setExact] = useState<string | null>(null);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setLoading(false);
      setExact(null);
      return;
    }

    let cancelled = false;
    setLoading(true);

    void (async () => {
      const [rows, exactMatch] = await Promise.all([searchPackages(query), checkExactMatch(query)]);
      if (cancelled) return;
      setExact(exactMatch);
      setResults(rows);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [query]);

  return { results, loading, exact };
}
