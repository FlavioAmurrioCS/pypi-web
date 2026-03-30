# /// script
# requires-python = ">=3.14"
# dependencies = [
#     "httpx",
#     "packaging",
#     "python-metadata-parser",
#     "typer",
# ]
# ///

from __future__ import annotations

import asyncio
import io
import json
import re
import sqlite3
import tarfile
import zipfile
from collections.abc import AsyncGenerator
from dataclasses import dataclass
from datetime import datetime, timezone
from html.parser import HTMLParser
from packaging.version import Version
from typing import Annotated
from urllib.parse import urljoin

import httpx
import typer
from python_metadata_parser.core_metadata import loads as parse_metadata

DEFAULT_BASE_URL = "https://flavioamurriocs.github.io/pypi/simple/"

app = typer.Typer()


@dataclass
class ArtifactInfo:
    filename: str
    url: str
    requires_python: str | None
    has_core_metadata: bool
    is_wheel: bool
    sha256: str | None

    def to_dict(self) -> dict:
        return {
            "filename": self.filename,
            "url": self.url,
            "requires_python": self.requires_python,
            "has_core_metadata": self.has_core_metadata,
            "is_wheel": self.is_wheel,
            "sha256": self.sha256,
        }


class SimpleIndexParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.packages: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                self.packages.append(href.split("/")[0])


class PackagePageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.artifacts: list[ArtifactInfo] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "a":
            attr_dict = dict(attrs)
            href = attr_dict.get("href", "")
            if not href:
                return
            clean_href = href.split("#")[0]
            filename = clean_href.split("/")[-1]
            is_wheel = filename.endswith(".whl")
            is_sdist = filename.endswith(".tar.gz")
            if not (is_wheel or is_sdist):
                return
            sha256 = None
            if "#sha256=" in href:
                sha256 = href.split("#sha256=")[-1]
            requires_python = attr_dict.get("data-requires-python")
            has_core_metadata = attr_dict.get("data-core-metadata", "") == "true"
            self.artifacts.append(
                ArtifactInfo(
                    filename=filename,
                    url=href,
                    requires_python=requires_python,
                    has_core_metadata=has_core_metadata,
                    is_wheel=is_wheel,
                    sha256=sha256,
                )
            )


async def list_packages(
    client: httpx.AsyncClient, index_url: str
) -> AsyncGenerator[str, None]:
    """Stream all package names from a simple index.
    Uses HTTP streaming to avoid buffering the full index in memory."""
    href_re = re.compile(r'href="/simple/([^"/]+)/"')
    async with client.stream("GET", index_url) as resp:
        resp.raise_for_status()
        async for line in resp.aiter_lines():
            if "<a " in line:
                for m in href_re.finditer(line):
                    yield m.group(1)


async def _fetch_sidecar_metadata(
    client: httpx.AsyncClient, artifact: ArtifactInfo
) -> tuple[ArtifactInfo, Version | None, str | None]:
    """Fetch the sidecar METADATA to extract the version. Returns
    (artifact, version_or_None, sidecar_text_or_None)."""
    try:
        clean_url = artifact.url.split("#")[0]
        metadata_url = f"{clean_url}.metadata"
        resp = await client.get(metadata_url)
        resp.raise_for_status()
        text = resp.text
        parsed = parse_metadata(text)
        ver_str = parsed.get("Version", "")
        if not ver_str:
            return (artifact, None, text)
        return (artifact, Version(ver_str), text)
    except Exception:
        return (artifact, None, None)


async def list_versions(
    client: httpx.AsyncClient, package_name: str, index_url: str
) -> list[tuple[Version, ArtifactInfo]]:
    """Fetch all artifacts for a package, newest version first.
    Returns a list of (version, artifact) tuples. Wheels are preferred
    over sdists at the same version. Each version appears once."""
    package_url = urljoin(index_url, f"{package_name}/")
    resp = await client.get(package_url)
    if resp.status_code == 404:
        return []
    resp.raise_for_status()
    parser = PackagePageParser()
    parser.feed(resp.text)
    artifacts = parser.artifacts
    if not artifacts:
        return []
    base = "https://pypi.org/"
    for a in artifacts:
        if not a.url.startswith("http"):
            a.url = base + a.url
    results = await asyncio.gather(
        *[_fetch_sidecar_metadata(client, a) for a in artifacts]
    )
    seen: set[str] = set()
    wheels = [(v, a) for (a, v, _s) in results if a.is_wheel and v is not None]
    sdists = [(v, a) for (a, v, _s) in results if not a.is_wheel and v is not None]
    wheels.sort(key=lambda x: x[0], reverse=True)
    sdists.sort(key=lambda x: x[0], reverse=True)
    output: list[tuple[Version, ArtifactInfo]] = []
    for v, a in wheels:
        ver_str = str(v)
        if ver_str not in seen:
            seen.add(ver_str)
            output.append((v, a))
    for v, a in sdists:
        ver_str = str(v)
        if ver_str not in seen:
            seen.add(ver_str)
            output.append((v, a))
    return output


async def fetch_metadata_for_artifact(
    client: httpx.AsyncClient, artifact: ArtifactInfo
) -> tuple[Version, ArtifactInfo, dict | None] | None:
    """Fetch metadata for a specific artifact. Returns (version, artifact, metadata)
    or None on failure."""
    sidecar_text: str | None = None
    try:
        clean_url = artifact.url.split("#")[0]
        metadata_url = f"{clean_url}.metadata"
        resp = await client.get(metadata_url)
        resp.raise_for_status()
        sidecar_text = resp.text
    except Exception:
        pass

    metadata = await _fetch_metadata(client, artifact, sidecar_text=sidecar_text)
    if metadata is None:
        return None
    ver_str = metadata.get("Version", "")
    if not ver_str:
        return None
    return (Version(ver_str), artifact, metadata)


async def _fetch_metadata(
    client: httpx.AsyncClient,
    artifact: ArtifactInfo,
    *,
    sidecar_text: str | None = None,
) -> dict | None:
    if sidecar_text:
        return parse_metadata(sidecar_text)
    if artifact.has_core_metadata:
        clean_url = artifact.url.split("#")[0]
        metadata_url = f"{clean_url}.metadata"
        try:
            resp = await client.get(metadata_url)
            resp.raise_for_status()
            return parse_metadata(resp.text)
        except httpx.HTTPError:
            pass
    try:
        clean_url = artifact.url.split("#")[0]
        resp = await client.get(clean_url)
        resp.raise_for_status()
        data = resp.content
    except httpx.HTTPError:
        return None
    if artifact.is_wheel:
        return _extract_from_wheel(data)
    return _extract_from_sdist(data)


def _extract_from_wheel(data: bytes) -> dict | None:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            for name in zf.namelist():
                if name.endswith(".dist-info/METADATA"):
                    return parse_metadata(zf.read(name))
            for name in zf.namelist():
                if name.endswith("/METADATA"):
                    return parse_metadata(zf.read(name))
    except Exception:
        return None
    return None


def _extract_from_sdist(data: bytes) -> dict | None:
    try:
        with tarfile.open(fileobj=io.BytesIO(data)) as tf:
            for member in tf.getmembers():
                if member.name.endswith("/PKG-INFO") or member.name.endswith(
                    "/METADATA"
                ):
                    f = tf.extractfile(member)
                    if f is not None:
                        return parse_metadata(
                            f.read().decode("utf-8", errors="replace")
                        )
    except Exception:
        return None
    return None


def init_db(db_path: str, *, drop: bool = False) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    if drop:
        conn.execute("DROP TABLE IF EXISTS packages")
        conn.execute("DROP TABLE IF EXISTS package_versions")
    else:
        _migrate(conn)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS packages (
            name              TEXT PRIMARY KEY,
            summary           TEXT,
            keywords          TEXT,
            author            TEXT,
            author_email      TEXT,
            project_url       TEXT,
            updated_at        TEXT
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS package_versions (
            name                       TEXT NOT NULL,
            version                    TEXT NOT NULL,
            summary                    TEXT,
            description                TEXT,
            description_content_type   TEXT,
            requires_dist              TEXT,
            requires_python            TEXT,
            license                    TEXT,
            license_expression         TEXT,
            classifier                 TEXT,
            project_url                TEXT,
            body                       TEXT,
            is_latest                  INTEGER DEFAULT 0,
            artifacts                  TEXT,
            PRIMARY KEY (name, version)
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_versions_name_latest "
        "ON package_versions(name, is_latest)"
    )
    conn.commit()
    return conn


def _migrate(conn: sqlite3.Connection) -> None:
    packages_cols = {row[1] for row in conn.execute("PRAGMA table_info(packages)")}
    if "metadata_version" in packages_cols:
        conn.execute("DROP TABLE IF EXISTS packages")
        return
    for col, _type in [
        ("summary", "TEXT"),
        ("keywords", "TEXT"),
        ("author", "TEXT"),
        ("author_email", "TEXT"),
        ("project_url", "TEXT"),
        ("updated_at", "TEXT"),
    ]:
        if col not in packages_cols:
            conn.execute(f"ALTER TABLE packages ADD COLUMN {col} {_type}")

    versions_cols = {
        row[1] for row in conn.execute("PRAGMA table_info(package_versions)")
    }
    for col, _type in [
        ("summary", "TEXT"),
        ("description", "TEXT"),
        ("description_content_type", "TEXT"),
        ("requires_dist", "TEXT"),
        ("requires_python", "TEXT"),
        ("license", "TEXT"),
        ("license_expression", "TEXT"),
        ("classifier", "TEXT"),
        ("project_url", "TEXT"),
        ("body", "TEXT"),
        ("is_latest", "INTEGER DEFAULT 0"),
        ("artifacts", "TEXT"),
    ]:
        if col not in versions_cols:
            conn.execute(f"ALTER TABLE package_versions ADD COLUMN {col} {_type}")

    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_versions_name_latest "
        "ON package_versions(name, is_latest)"
    )


_VERSION_LIST_FIELDS: set[str] = {
    "classifier",
    "requires_dist",
    "project_url",
}


def save_package(
    conn: sqlite3.Connection,
    name: str,
    metadata: dict,
) -> None:
    author = metadata.get("Author")
    author_email = metadata.get("Author-email")
    project_url = metadata.get("Project-URL")
    if isinstance(project_url, list):
        project_url = json.dumps(project_url)
    conn.execute(
        """
        INSERT OR REPLACE INTO packages (name, summary, keywords, author, author_email, project_url, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            name,
            metadata.get("Summary"),
            metadata.get("Keywords"),
            author if isinstance(author, str) else None,
            author_email if isinstance(author_email, str) else None,
            project_url,
            datetime.now(timezone.utc).isoformat(),
        ),
    )


def save_version(
    conn: sqlite3.Connection,
    name: str,
    metadata: dict,
    artifact: ArtifactInfo,
    is_latest: bool,
) -> None:
    classifier = metadata.get("Classifier")
    requires_dist = metadata.get("Requires-Dist")
    project_url = metadata.get("Project-URL")
    if isinstance(classifier, list):
        classifier = json.dumps(classifier)
    if isinstance(requires_dist, list):
        requires_dist = json.dumps(requires_dist)
    if isinstance(project_url, list):
        project_url = json.dumps(project_url)
    conn.execute(
        """
        INSERT OR REPLACE INTO package_versions
            (name, version, summary, description, description_content_type,
             requires_dist, requires_python, license, license_expression,
             classifier, project_url, body, is_latest, artifacts)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            name,
            metadata.get("Version"),
            metadata.get("Summary"),
            metadata.get("Description"),
            metadata.get("Description-Content-Type"),
            requires_dist,
            metadata.get("Requires-Python"),
            metadata.get("License"),
            metadata.get("License-Expression"),
            classifier,
            project_url,
            metadata.get("Body"),
            1 if is_latest else 0,
            json.dumps(artifact.to_dict()),
        ),
    )


async def fetch_one_package(
    client: httpx.AsyncClient,
    package: str,
    index_url: str,
    conn: sqlite3.Connection,
    semaphore: asyncio.Semaphore,
    successful: list[int],
    failed: list[int],
    count_ref: list[int],
) -> None:
    async with semaphore:
        count_ref[0] += 1
        try:
            versions = await list_versions(client, package, index_url)
            if not versions:
                typer.secho(
                    f"[FAIL] {package}: no artifacts found", fg=typer.colors.RED
                )
                failed[0] += 1
                return

            results = await asyncio.gather(
                *[
                    fetch_metadata_for_artifact(client, artifact)
                    for _ver, artifact in versions
                ]
            )

            valid = [r for r in results if r is not None]
            if not valid:
                typer.secho(
                    f"[FAIL] {package}: could not fetch metadata for any version",
                    fg=typer.colors.RED,
                )
                failed[0] += 1
                return

            versions_meta: list[tuple[Version, dict, ArtifactInfo]] = [
                (v, m, a) for (v, a, m) in valid if m is not None
            ]

            latest_meta = versions_meta[0][1]

            conn.execute(
                "UPDATE package_versions SET is_latest = 0 WHERE name = ?", (package,)
            )

            for i, (ver, meta, artifact) in enumerate(versions_meta):
                is_latest = i == 0
                save_version(conn, package, meta, artifact, is_latest)

            save_package(conn, package, latest_meta)
            conn.commit()

            successful[0] += 1
            typer.echo(
                f"  [{count_ref[0]}] {package}: {latest_meta.get('Name', package)} {latest_meta.get('Version')} ({len(versions_meta)} version(s))"
            )
        except Exception as e:
            typer.secho(f"[FAIL] {package}: {e}", fg=typer.colors.RED)
            failed[0] += 1


@app.command()
def packages(
    base_url: str = typer.Option(DEFAULT_BASE_URL, help="Base URL of the simple index"),
) -> None:
    """List all package names from the index, one per line."""
    index_url = base_url.rstrip("/") + "/"

    async def _run() -> None:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as client:
            async for pkg in list_packages(client, index_url):
                typer.echo(pkg)

    asyncio.run(_run())


@app.command()
def versions(
    package: Annotated[str, typer.Argument(help="Package name")],
    base_url: str = typer.Option(DEFAULT_BASE_URL, help="Base URL of the simple index"),
) -> None:
    """List all available versions for a package, newest first."""
    index_url = base_url.rstrip("/") + "/"

    async def _run() -> None:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as client:
            found = False
            for ver, _artifact in await list_versions(client, package, index_url):
                typer.echo(ver)
                found = True
            if not found:
                typer.secho(
                    f"Package '{package}' not found in index", fg=typer.colors.YELLOW
                )

    asyncio.run(_run())


@app.command()
def scrape(
    db_path: str = typer.Option("pypi.db", help="Path to SQLite database"),
    base_url: str = typer.Option(DEFAULT_BASE_URL, help="Base URL of the simple index"),
    concurrency: int = typer.Option(10, help="Max concurrent requests"),
) -> None:
    """Scrape all packages from a PyPI simple index and save metadata to SQLite."""
    index_url = base_url.rstrip("/") + "/"
    typer.echo(f"Fetching index from {index_url}...")
    asyncio.run(_scrape_index(index_url, db_path, concurrency, drop=True))


async def _scrape_index(
    index_url: str, db_path: str, concurrency: int, *, drop: bool = False
) -> None:
    conn = init_db(db_path, drop=drop)
    semaphore = asyncio.Semaphore(concurrency)
    successful = [0]
    failed = [0]
    count: list[int] = [0]

    async def fetch_one(client: httpx.AsyncClient, pkg: str) -> None:
        await fetch_one_package(
            client, pkg, index_url, conn, semaphore, successful, failed, count
        )

    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as client:
        pkg_list: list[str] = []
        async for pkg in list_packages(client, index_url):
            pkg_list.append(pkg)
        typer.echo(f"Found {len(pkg_list)} package(s) in the index.")
        tasks = [fetch_one(client, pkg) for pkg in pkg_list]
        await asyncio.gather(*tasks)
    typer.secho(
        f"\nDone. Successfully scraped {successful[0]} package(s), {failed[0]} failed.",
        fg=typer.colors.GREEN if failed[0] == 0 else typer.colors.YELLOW,
    )


@app.command()
def sync(
    packages_file: Annotated[
        typer.FileText,
        typer.Argument(help="File with package names, one per line"),
    ],
    db_path: str = typer.Option("pypi.db", help="Path to SQLite database"),
    base_url: str = typer.Option(DEFAULT_BASE_URL, help="Base URL of the simple index"),
    concurrency: int = typer.Option(10, help="Max concurrent requests"),
) -> None:
    """Sync metadata for specific packages listed in PACKAGES_FILE."""
    index_url = base_url.rstrip("/") + "/"
    content = packages_file.read()
    packages = _read_packages(content)
    typer.echo(f"Loaded {len(packages)} package(s) from file.")
    asyncio.run(_sync_packages(packages, index_url, db_path, concurrency))


async def _sync_packages(
    packages: list[str], index_url: str, db_path: str, concurrency: int
) -> None:
    conn = init_db(db_path)
    semaphore = asyncio.Semaphore(concurrency)
    successful = [0]
    failed = [0]
    count: list[int] = [0]

    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as client:
        tasks = [
            fetch_one_package(
                client, pkg, index_url, conn, semaphore, successful, failed, count
            )
            for pkg in packages
        ]
        await asyncio.gather(*tasks)
    typer.secho(
        f"\nDone. Successfully scraped {successful[0]} package(s), {failed[0]} failed.",
        fg=typer.colors.GREEN if failed[0] == 0 else typer.colors.YELLOW,
    )


def _read_packages(content: str | bytes) -> list[str]:
    if isinstance(content, bytes):
        content = content.decode("utf-8")
    seen: set[str] = set()
    packages: list[str] = []
    for line in content.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line not in seen:
            seen.add(line)
            packages.append(line)
    return packages


if __name__ == "__main__":
    app()
