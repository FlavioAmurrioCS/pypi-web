import { marked, Renderer } from "marked";
import hljs from "highlight.js/lib/core";
import python from "highlight.js/lib/languages/python";
import bash from "highlight.js/lib/languages/bash";
import xml from "highlight.js/lib/languages/xml";
import json from "highlight.js/lib/languages/json";
import yaml from "highlight.js/lib/languages/yaml";
import plaintext from "highlight.js/lib/languages/plaintext";
import javascript from "highlight.js/lib/languages/javascript";
import css from "highlight.js/lib/languages/css";
import sql from "highlight.js/lib/languages/sql";
import ini from "highlight.js/lib/languages/ini";
import diff from "highlight.js/lib/languages/diff";

hljs.registerLanguage("python", python);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("shell", bash);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("html", xml);
hljs.registerLanguage("json", json);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("plaintext", plaintext);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("js", javascript);
hljs.registerLanguage("css", css);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("ini", ini);
hljs.registerLanguage("diff", diff);

const renderer = new Renderer();
renderer.code = ({ text, lang }: { text: string; lang?: string }) => {
  if (lang === "mermaid") {
    return `<pre class="mermaid">${text}</pre>`;
  }
  const language = lang && hljs.getLanguage(lang) ? lang : undefined;
  const highlighted = language
    ? hljs.highlight(text, { language }).value
    : hljs.highlightAuto(text).value;
  return `<pre><code class="hljs">${highlighted}</code></pre>`;
};
marked.use({ renderer });

export function parseJsonList(raw: string | string[] | null): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function formatLicense(pkg: {
  license: string | null;
  license_expression: string | null;
}): string {
  if (pkg.license_expression) return pkg.license_expression;
  if (pkg.license) return pkg.license;
  return "";
}

export function formatProjectUrls(raw: string[]): Array<{ label: string; url: string }> {
  return raw.map((entry) => {
    const commaIdx = entry.indexOf(",");
    if (commaIdx === -1) return { label: entry, url: entry };
    return {
      label: entry.slice(0, commaIdx).trim(),
      url: entry.slice(commaIdx + 1).trim(),
    };
  });
}

export function formatClassifiers(raw: string[]): string[] {
  return raw;
}

export interface Dependency {
  package: string;
  version: string;
  marker: string | null;
  extra: string | null;
}

export interface DependencyGroups {
  core: Dependency[];
  extras: Record<string, Dependency[]>;
}

export function formatDependenciesGrouped(raw: string[]): DependencyGroups {
  const deps = raw;
  const core: Dependency[] = [];
  const extrasMap: Record<string, Dependency[]> = {};

  for (const dep of deps) {
    const parsed = parseDependency(dep);
    if (parsed.extra) {
      if (!extrasMap[parsed.extra]) extrasMap[parsed.extra] = [];
      extrasMap[parsed.extra].push(parsed);
    } else {
      core.push(parsed);
    }
  }

  return { core, extras: extrasMap };
}

function parseDependency(dep: string): Dependency {
  const semiIdx = dep.indexOf(";");
  const beforeSemi = semiIdx === -1 ? dep.trim() : dep.slice(0, semiIdx).trim();
  const marker = semiIdx === -1 ? null : dep.slice(semiIdx + 1).trim();

  const match = beforeSemi.match(/^([a-zA-Z0-9._-]+)\s*(.*)$/);
  const packageName = match ? match[1] : beforeSemi;
  const version = match && match[2] ? match[2] : "";

  let extra: string | null = null;
  if (marker) {
    const extraMatch = marker.match(/extra\s*==\s*['"]([^'"]+)['"]/);
    if (extraMatch) extra = extraMatch[1];
  }

  return { package: packageName, version, marker, extra };
}

export function formatDependencies(raw: string[]): string[] {
  const { core, extras } = formatDependenciesGrouped(raw);
  const result: string[] = core.map((d) => (d.version ? `${d.package} ${d.version}` : d.package));
  for (const [extraName, deps] of Object.entries(extras)) {
    for (const d of deps) {
      result.push(
        d.version ? `${d.package} ${d.version} [${extraName}]` : `${d.package} [${extraName}]`,
      );
    }
  }
  return result;
}

export function formatExtras(raw: string[]): string[] {
  return raw;
}

export interface AuthorInfo {
  name: string;
  email: string | null;
}

export function formatAuthor(author: string | null, email: string | null): AuthorInfo | null {
  if (!author && !email) return null;

  if (author && email) {
    const match = author.match(/^([^<]+)\s*<(.+)>$/);
    if (match) {
      const isNoreply = email.toLowerCase().includes("noreply");
      return {
        name: match[1].trim(),
        email: isNoreply ? null : email,
      };
    }
    return { name: author, email: email.includes("noreply") ? null : email };
  }

  if (author) {
    const match = author.match(/^([^<]+)\s*<(.+)>$/);
    if (match) {
      const isNoreply = match[2].toLowerCase().includes("noreply");
      return { name: match[1].trim(), email: isNoreply ? null : match[2].trim() };
    }
    return { name: author, email: null };
  }

  return null;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function renderDescription(text: string | null, contentType: string | null): string {
  if (!text) return "";

  const ct = (contentType || "text/plain").toLowerCase();

  if (ct === "text/plain" || ct === "text/x-rst") {
    return text
      .split("\n")
      .map((line) => (line ? escapeHtml(line) : "&nbsp;"))
      .join("<br>");
  }

  if (ct === "text/markdown") {
    return marked.parse(text) as string;
  }

  if (ct === "text/html") {
    return sanitizeHtml(text);
  }

  return text
    .split("\n")
    .map((line) => (line ? escapeHtml(line) : "&nbsp;"))
    .join("<br>");
}

function sanitizeHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/\bon\w+\s*=/gi, "data-removed=")
    .replace(/javascript:/gi, "removed:");
}

export function formatKeywords(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}
