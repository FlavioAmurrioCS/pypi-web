import type { PackageSummary } from "../types.ts";
import { initDb, searchPackages, exactMatch } from "../db.ts";
import { useState, useEffect } from "preact/hooks";

interface Props {
  q?: string;
}

export function SearchResults(props: Props) {
  const query = props.q ?? "";
  const [results, setResults] = useState<PackageSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    void initDb()
      .then(() => Promise.all([searchPackages(query), exactMatch(query)]))
      .then(([rows, ex]) => {
        setResults(rows);
        setLoading(false);
        if (ex && rows.length === 1) {
          window.location.hash = `#/project/${ex}`;
        }
      })
      .catch(() => setLoading(false));
  }, [query]);

  if (!query.trim()) {
    return (
      <main class="main-content">
        <div class="container">
          <h1>Search</h1>
          <p class="muted">Enter a search term above.</p>
        </div>
      </main>
    );
  }

  if (loading) {
    return (
      <main class="main-content">
        <div class="container">
          <div class="loading">Searching...</div>
        </div>
      </main>
    );
  }

  if (results.length === 0) {
    return (
      <main class="main-content">
        <div class="container">
          <h1 class="search-heading">
            Search results for <span class="query-text">"{query}"</span>
          </h1>
          <div class="no-results">
            <p>No packages found matching "{query}".</p>
            <p class="muted">Try a different search term or check your spelling.</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main class="main-content">
      <div class="container">
        <h1 class="search-heading">
          Search results for <span class="query-text">"{query}"</span>
        </h1>
        <p class="results-count">
          {results.length} package{results.length !== 1 ? "s" : ""} found
        </p>
        <div class="package-grid">
          {results.map((pkg) => (
            <a key={pkg.name} href={`#/project/${pkg.name}`} class="package-card">
              <div class="card-header">
                <span class="card-name">{pkg.name}</span>
                <span class="card-version">{pkg.version}</span>
              </div>
              {pkg.summary && <p class="card-summary">{pkg.summary}</p>}
              {pkg.keywords && (
                <div class="card-keywords">
                  {pkg.keywords
                    .split(",")
                    .slice(0, 5)
                    .map((k) => (
                      <span key={k} class="keyword-badge">
                        {k.trim()}
                      </span>
                    ))}
                </div>
              )}
            </a>
          ))}
        </div>
      </div>
    </main>
  );
}
