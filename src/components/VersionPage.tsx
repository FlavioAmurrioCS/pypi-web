import { useEffect, useState, useRef } from "preact/hooks";
import { initDb, getVersion, getVersions } from "../db.ts";
import type { Package, VersionSummary } from "../types.ts";
import { useMermaid } from "../hooks/useMermaid.ts";
import {
  formatAuthor,
  formatLicense,
  formatProjectUrls,
  formatClassifiers,
  formatDependenciesGrouped,
  renderDescription,
} from "../utils/format.ts";

interface Props {
  name?: string;
  version?: string;
}

function copyToClipboard(text: string) {
  void navigator.clipboard.writeText(text);
}

function CopyButton(props: { text: string; title: string }) {
  return (
    <button class="copy-button" onClick={() => copyToClipboard(props.text)} title={props.title}>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.2" />
        <path d="M2 10V2h8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
      </svg>
    </button>
  );
}

export function VersionPage(props: Props) {
  const [pkg, setPkg] = useState<Package | null>(null);
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const descriptionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!props.name || !props.version) return;
    setLoading(true);
    setNotFound(false);
    void initDb()
      .then(() => Promise.all([getVersion(props.name!, props.version!), getVersions(props.name!)]))
      .then(([result, vers]) => {
        setPkg(result);
        setVersions(vers);
        setLoading(false);
        if (!result) setNotFound(true);
      })
      .catch(() => setLoading(false));
  }, [props.name, props.version]);

  useMermaid(descriptionRef);

  if (loading) {
    return (
      <main class="main-content">
        <div class="container">
          <div class="loading">Loading version...</div>
        </div>
      </main>
    );
  }

  if (notFound || !pkg) {
    return (
      <main class="main-content">
        <div class="container">
          <div class="not-found">
            <h1>Version not found</h1>
            <p>
              {props.name} {props.version} does not exist in this index.
            </p>
          </div>
        </div>
      </main>
    );
  }

  const license = formatLicense(pkg);
  const projectUrls = formatProjectUrls(pkg.project_url);
  const classifiers = formatClassifiers(pkg.classifier);
  const depGroups = formatDependenciesGrouped(pkg.requires_dist);
  const authorInfo = formatAuthor(pkg.author, pkg.author_email);

  return (
    <main class="main-content">
      <div class="container">
        <div class="package-header-banner">
          <div class="package-header">
            <div class="package-header-left">
              <h1 class="package-title">
                {pkg.name}
                <span class="package-version-inline"> {pkg.version}</span>
              </h1>
              <div class="install-row">
                <code class="install-command">
                  pip install {pkg.name}=={pkg.version}
                </code>
                <button
                  class="copy-button"
                  onClick={() => {
                    void navigator.clipboard.writeText(`pip install ${pkg.name}==${pkg.version}`);
                  }}
                  title="Copy install command"
                >
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <rect
                      x="4"
                      y="4"
                      width="8"
                      height="8"
                      rx="1"
                      stroke="currentColor"
                      stroke-width="1.2"
                    />
                    <path
                      d="M2 10V2h8"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </svg>
                  Copy
                </button>
              </div>
            </div>
            <div class="package-header-right">
              {pkg.is_latest === 1 && (
                <a class="status-badge status-badge--good" href={`#/project/${pkg.name}`}>
                  Latest version
                </a>
              )}
              {versions.length > 0 && (
                <div class="version-select-row">
                  <select
                    id="version-select"
                    class="version-select"
                    value={pkg.version}
                    onChange={(e) => {
                      const target = e.currentTarget as HTMLSelectElement;
                      window.location.hash = `#/project/${pkg.name}/${target.value}`;
                    }}
                  >
                    {versions.map((v) => (
                      <option key={v.version} value={v.version}>
                        {v.version}
                        {v.is_latest === 1 ? " (latest)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
          {pkg.summary && <p class="package-summary">{pkg.summary}</p>}
        </div>

        <div class="package-layout">
          <aside class="package-sidebar">
            {authorInfo && (
              <section class="sidebar-section">
                <h2 class="sidebar-heading">Author</h2>
                <p class="sidebar-value author-name">{authorInfo.name}</p>
                {authorInfo.email && (
                  <a class="sidebar-email" href={`mailto:${authorInfo.email}`}>
                    {authorInfo.email}
                  </a>
                )}
              </section>
            )}
            {license && (
              <section class="sidebar-section">
                <h2 class="sidebar-heading">License</h2>
                <p class="sidebar-value">{license}</p>
              </section>
            )}
            {pkg.requires_python && (
              <section class="sidebar-section">
                <h2 class="sidebar-heading">Requires Python</h2>
                <p class="sidebar-value">{pkg.requires_python}</p>
              </section>
            )}
            {projectUrls.length > 0 && (
              <section class="sidebar-section">
                <h2 class="sidebar-heading">Project Links</h2>
                <ul class="project-links">
                  {projectUrls.map((pu) => (
                    <li key={pu.url}>
                      <a href={pu.url} target="_blank" rel="noreferrer">
                        {pu.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {classifiers.length > 0 && (
              <section class="sidebar-section">
                <h2 class="sidebar-heading">Classifiers</h2>
                <ul class="classifier-list">
                  {classifiers.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </section>
            )}
            {(depGroups.core.length > 0 || Object.keys(depGroups.extras).length > 0) && (
              <section class="sidebar-section">
                <h2 class="sidebar-heading">Dependencies</h2>
                {depGroups.core.length > 0 && (
                  <ul class="deps-list">
                    {depGroups.core.map((d) => (
                      <li key={d.package}>
                        {d.package}
                        {d.version && <span class="dep-version"> {d.version}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {Object.entries(depGroups.extras).map(([extraName, deps]) => (
                  <div key={extraName} class="deps-group">
                    <span class="extra-badge">{extraName}</span>
                    <ul class="deps-group-list">
                      {deps.map((d) => (
                        <li key={d.package}>
                          {d.package}
                          {d.version && <span class="dep-version"> {d.version}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            )}
          </aside>

          <div class="package-body">
            {pkg.artifacts.length > 0 && (
              <section class="download-files">
                <h2 class="section-heading">Download files</h2>
                <table class="files-table">
                  <thead>
                    <tr>
                      <th>Filename</th>
                      <th>Type</th>
                      <th>Requires</th>
                      <th>URL</th>
                      <th>SHA256</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pkg.artifacts.map((artifact) => (
                      <tr key={artifact.filename} class="file-entry">
                        <td class="file-name">{artifact.filename}</td>
                        <td>
                          <span class={`type-badge ${artifact.is_wheel ? "wheel" : "source"}`}>
                            {artifact.is_wheel ? "Wheel" : "Source"}
                          </span>
                        </td>
                        <td class="file-requires">
                          {artifact.requires_python || <span class="muted">—</span>}
                        </td>
                        <td class="file-url">
                          <span class="truncated-url" title={artifact.url}>
                            {artifact.url}
                          </span>
                        </td>
                        <td class="file-sha">
                          {artifact.sha256 ? (
                            <span class="truncated-sha" title={artifact.sha256}>
                              {artifact.sha256.slice(0, 16)}...
                            </span>
                          ) : (
                            <span class="muted">—</span>
                          )}
                        </td>
                        <td>
                          <CopyButton text={artifact.url} title="Copy URL" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
            {pkg.body && (
              <div
                ref={descriptionRef}
                class="package-description"
                dangerouslySetInnerHTML={{
                  __html: renderDescription(pkg.body, pkg.description_content_type),
                }}
              />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
