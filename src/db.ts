import initSqlJs from "sql.js";
import type { Database } from "sql.js";
import type { Artifact, Package, PackageSummary, VersionSummary } from "./types.ts";

let db: Database | null = null;
let dbReady = false;

export async function initDb(): Promise<void> {
  if (dbReady) return;
  const SQL = await initSqlJs({
    locateFile: (file: string) => `https://unpkg.com/sql.js@1.14.1/dist/${file}`,
  });
  const res = await fetch("/pypi.db");
  const buf = await res.arrayBuffer();
  db = new SQL.Database(new Uint8Array(buf));
  dbReady = true;
}

function getDb(): Database {
  if (!db) throw new Error("Database not initialized. Call initDb() first.");
  return db;
}

function parseJsonField(raw: unknown): string[] {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function rowToPackage(row: unknown[], columns: string[]): Package {
  const obj: Record<string, unknown> = {};
  columns.forEach((c, i) => {
    obj[c] = row[i];
  });
  return {
    name: String(obj["name"]),
    version: typeof obj["version"] === "string" ? obj["version"] : "",
    summary: obj["summary"] as string | null,
    description: obj["description"] as string | null,
    description_content_type: obj["description_content_type"] as string | null,
    requires_dist: parseJsonField(obj["requires_dist"]),
    requires_python: obj["requires_python"] as string | null,
    license: obj["license"] as string | null,
    license_expression: obj["license_expression"] as string | null,
    classifier: parseJsonField(obj["classifier"]),
    project_url: parseJsonField(obj["project_url"]),
    body: obj["body"] as string | null,
    is_latest: obj["is_latest"] as number,
    artifacts: parseJsonField(obj["artifacts"]) as unknown as Artifact[],
    author: obj["author"] as string | null,
    author_email: obj["author_email"] as string | null,
    keywords: obj["keywords"] as string | null,
    updated_at: obj["updated_at"] as string | null,
  };
}

export async function searchPackages(query: string): Promise<PackageSummary[]> {
  await initDb();
  const q = `%${query}%`;
  const rows = getDb().exec(
    `SELECT p.name, pv.version, p.summary, p.keywords
     FROM packages p
     JOIN package_versions pv ON pv.name = p.name AND pv.is_latest = 1
     WHERE p.name LIKE ? COLLATE NOCASE
     ORDER BY
       CASE WHEN p.name = ? COLLATE NOCASE THEN 0
            WHEN p.name LIKE ? || '%' COLLATE NOCASE THEN 1
            ELSE 2 END,
       p.name
     LIMIT 20`,
    [q, query, query],
  );
  if (!rows.length) return [];
  return rows[0].values.map((row) => ({
    name: String(row[0]),
    version: String(row[1]),
    summary: row[2] as string | null,
    keywords: row[3] as string | null,
  }));
}

export async function getAllPackages(): Promise<PackageSummary[]> {
  await initDb();
  const rows = getDb().exec(
    `SELECT p.name, pv.version, p.summary, p.keywords
     FROM packages p
     JOIN package_versions pv ON pv.name = p.name AND pv.is_latest = 1
     ORDER BY p.name COLLATE NOCASE`,
  );
  if (!rows.length) return [];
  return rows[0].values.map((row) => ({
    name: String(row[0]),
    version: String(row[1]),
    summary: row[2] as string | null,
    keywords: row[3] as string | null,
  }));
}

export async function getPackage(name: string): Promise<Package | null> {
  await initDb();
  const rows = getDb().exec(
    `SELECT
       pv.name, pv.version, pv.summary, pv.description,
       pv.description_content_type, pv.requires_dist, pv.requires_python,
       pv.license, pv.license_expression, pv.classifier, pv.project_url,
       pv.body, pv.is_latest, pv.artifacts,
       p.author, p.author_email, p.keywords, p.updated_at
     FROM package_versions pv
     JOIN packages p ON p.name = pv.name
     WHERE pv.name = ? COLLATE NOCASE AND pv.is_latest = 1`,
    [name],
  );
  if (!rows.length || !rows[0].values.length) return null;
  const cols = rows[0].columns;
  return rowToPackage(rows[0].values[0], cols);
}

export async function exactMatch(query: string): Promise<string | null> {
  await initDb();
  const rows = getDb().exec(`SELECT name FROM packages WHERE name = ? COLLATE NOCASE`, [query]);
  if (!rows.length || !rows[0].values.length) return null;
  return String(rows[0].values[0][0]);
}

function parseVersionParts(v: string): Array<number | string> {
  const parts: Array<number | string> = [];
  const regex = /(\d+|[a-zA-Z]+)/g;
  let match;
  while ((match = regex.exec(v)) !== null) {
    parts.push(match[0]);
  }
  return parts;
}

function compareVersions(a: string, b: string): number {
  const aParts = parseVersionParts(a);
  const bParts = parseVersionParts(b);
  const maxLen = Math.max(aParts.length, bParts.length);

  for (let i = 0; i < maxLen; i++) {
    const aPart = aParts[i];
    const bPart = bParts[i];

    if (aPart === undefined) return -1;
    if (bPart === undefined) return 1;

    const aNum = Number(aPart);
    const bNum = Number(bPart);

    if (!isNaN(aNum) && !isNaN(bNum)) {
      if (aNum !== bNum) return aNum - bNum;
    } else {
      const cmp = String(aPart).localeCompare(String(bPart));
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

export async function getVersions(name: string): Promise<VersionSummary[]> {
  await initDb();
  const rows = getDb().exec(
    `SELECT version, is_latest FROM package_versions WHERE name = ? COLLATE NOCASE`,
    [name],
  );
  if (!rows.length) return [];
  return rows[0].values
    .map((row) => ({
      version: String(row[0]),
      is_latest: row[1] as number,
    }))
    .sort((a, b) => compareVersions(b.version, a.version));
}

export async function getVersion(name: string, version: string): Promise<Package | null> {
  await initDb();
  const rows = getDb().exec(
    `SELECT
       pv.name, pv.version, pv.summary, pv.description,
       pv.description_content_type, pv.requires_dist, pv.requires_python,
       pv.license, pv.license_expression, pv.classifier, pv.project_url,
       pv.body, pv.is_latest, pv.artifacts,
       p.author, p.author_email, p.keywords, p.updated_at
     FROM package_versions pv
     JOIN packages p ON p.name = pv.name
     WHERE pv.name = ? COLLATE NOCASE AND pv.version = ?`,
    [name, version],
  );
  if (!rows.length || !rows[0].values.length) return null;
  const cols = rows[0].columns;
  return rowToPackage(rows[0].values[0], cols);
}
