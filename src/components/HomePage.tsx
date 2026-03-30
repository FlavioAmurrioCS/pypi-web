import { useState, useEffect } from "preact/hooks";
import { initDb, getAllPackages } from "../db.ts";
import type { PackageSummary } from "../types.ts";

export function HomePage() {
  const [allPackages, setAllPackages] = useState<PackageSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const handler = () => {
      const hash = window.location.hash || "#/";
      const q = new URLSearchParams(hash.split("?")[1] || "").get("q") || "";
      setQuery(q);
    };
    handler();
    window.addEventListener("hashchange", handler);
    return () => window.removeEventListener("hashchange", handler);
  }, []);

  useEffect(() => {
    void initDb()
      .then(() => getAllPackages())
      .then((pkgs) => {
        setAllPackages(pkgs);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const filtered = query.trim()
    ? allPackages.filter((pkg) => pkg.name.toLowerCase().includes(query.toLowerCase()))
    : allPackages;

  if (loading) {
    return (
      <main class="main-content">
        <div class="container">
          <div class="loading">Loading packages...</div>
        </div>
      </main>
    );
  }

  return (
    <main class="main-content">
      <div class="container">
        <div class="home-results-header">
          <p class="results-count">
            {query.trim()
              ? `${filtered.length} of ${allPackages.length} packages`
              : `${allPackages.length} packages`}
          </p>
        </div>
        {filtered.length > 0 ? (
          <div class="package-list">
            <div class="package-list-header">
              <span class="list-col-name">Package</span>
              <span class="list-col-version">Version</span>
              <span class="list-col-summary">Summary</span>
            </div>
            <div class="package-list-body">
              {filtered.map((pkg) => (
                <a key={pkg.name} href={`#/project/${pkg.name}`} class="package-list-row">
                  <span class="list-col-name">
                    <span class="list-name">{pkg.name}</span>
                  </span>
                  <span class="list-col-version">
                    <span class="list-version">{pkg.version}</span>
                  </span>
                  <span class="list-col-summary">
                    <span class="list-summary">{pkg.summary || "—"}</span>
                  </span>
                </a>
              ))}
            </div>
          </div>
        ) : (
          query.trim() && (
            <div class="no-results">
              <p>No packages found matching "{query}".</p>
            </div>
          )
        )}
      </div>
    </main>
  );
}
