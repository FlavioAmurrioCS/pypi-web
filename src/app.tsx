import { useEffect, useState } from "preact/hooks";
import { createElement } from "preact";
import type { ComponentChildren } from "preact";
import { Header } from "./components/Header.tsx";
import { HomePage } from "./components/HomePage.tsx";
import { SearchResults } from "./components/SearchResults.tsx";
import { PackagePage } from "./components/PackagePage.tsx";
import { VersionPage } from "./components/VersionPage.tsx";

type RouteComponent = (props: Record<string, string>) => ComponentChildren;

interface RouteDef {
  pattern: string;
  component: RouteComponent;
}

const routes: RouteDef[] = [
  { pattern: "#/", component: HomePage as RouteComponent },
  { pattern: "#/search", component: SearchResults as RouteComponent },
  { pattern: "#/project/:name/:version", component: VersionPage as RouteComponent },
  { pattern: "#/project/:name", component: PackagePage as RouteComponent },
];

function matchRoute(
  hash: string,
): { component: RouteComponent; props: Record<string, string> } | null {
  const [pathPart, queryPart] = hash.slice(1).split("?");

  for (const route of routes) {
    const pattern = route.pattern.slice(1);
    const parts = pattern.split("/");
    const hashParts = pathPart.split("/");

    if (parts.length !== hashParts.length) continue;

    const props: Record<string, string> = {};
    let match = true;

    for (let i = 0; i < parts.length; i++) {
      if (parts[i].startsWith(":")) {
        props[parts[i].slice(1)] = decodeURIComponent(hashParts[i]);
      } else if (parts[i] !== hashParts[i]) {
        match = false;
        break;
      }
    }

    if (match) {
      if (queryPart) {
        for (const pair of queryPart.split("&")) {
          const [k, v] = pair.split("=");
          if (k) props[k] = decodeURIComponent(v || "");
        }
      }
      return { component: route.component, props };
    }
  }
  return null;
}

function getHash(): string {
  return window.location.hash || "#/";
}

function navigate(url: string) {
  window.location.hash = url.startsWith("#") ? url : `#${url}`;
}

export function App() {
  const [url, setUrl] = useState(getHash);

  useEffect(() => {
    const handler = () => setUrl(getHash());
    window.addEventListener("hashchange", handler);
    if (!window.location.hash) window.location.hash = "#/";
    return () => window.removeEventListener("hashchange", handler);
  }, []);

  const matched = matchRoute(url);
  if (!matched) return <Header />;

  return (
    <>
      <Header />
      {createElement(matched.component, matched.props)}
    </>
  );
}

export { navigate };
