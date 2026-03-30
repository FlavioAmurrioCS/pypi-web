import { useState, useRef, useEffect } from "preact/hooks";
import { navigate } from "../app.tsx";
import { useSearch } from "../hooks/useSearch.ts";

export function SearchBar() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const { results, loading, exact } = useSearch(query);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setSelectedIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSubmit(e: Event) {
    e.preventDefault();
    if (!query.trim()) return;
    if (exact) {
      navigate(`#/project/${exact}`);
    } else {
      navigate(`#/search?q=${encodeURIComponent(query.trim())}`);
    }
    setOpen(false);
    setQuery("");
    setSelectedIndex(-1);
  }

  function handleSelect(name: string) {
    navigate(`#/project/${name}`);
    setOpen(false);
    setQuery("");
    setSelectedIndex(-1);
  }

  function handleKeyDown(e: KeyboardEvent) {
    const maxIndex = Math.min(results.length, 8) - 1;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (maxIndex >= 0) {
        setSelectedIndex((prev) => (prev >= maxIndex ? 0 : prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (maxIndex >= 0) {
        setSelectedIndex((prev) => (prev <= 0 ? maxIndex : prev - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selectedIndex >= 0 && results[selectedIndex]) {
        handleSelect(results[selectedIndex].name);
      } else if (exact) {
        handleSelect(exact);
      } else if (results.length > 0) {
        handleSelect(results[0].name);
      } else if (query.trim()) {
        navigate(`#/search?q=${encodeURIComponent(query.trim())}`);
        setOpen(false);
        setSelectedIndex(-1);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      setSelectedIndex(-1);
    }
  }

  return (
    <div class="search-wrapper" ref={ref}>
      <form class="search-form" onSubmit={handleSubmit}>
        <input
          type="search"
          name="q"
          class="search-input"
          placeholder="Search packages..."
          value={query}
          onInput={(e) => {
            setQuery((e.target as HTMLInputElement).value);
            setOpen(true);
            setSelectedIndex(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          autocomplete="off"
          aria-label="Search packages"
          aria-autocomplete="list"
          aria-expanded={open && query.length > 0}
          aria-activedescendant={selectedIndex >= 0 ? `search-result-${selectedIndex}` : undefined}
        />
        <button type="submit" class="search-button" aria-label="Search">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" stroke-width="1.5" />
            <path
              d="M10.5 10.5L14 14"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </form>

      {open && query.length > 0 && (
        <div class="search-dropdown" role="listbox">
          {loading && <div class="search-loading">Searching...</div>}
          {!loading && results.length === 0 && <div class="search-empty">No packages found</div>}
          {!loading &&
            results.slice(0, 8).map((pkg, i) => (
              <button
                key={pkg.name}
                id={`search-result-${i}`}
                class={`search-result${selectedIndex === i ? " selected" : ""}`}
                role="option"
                aria-selected={selectedIndex === i}
                onClick={() => handleSelect(pkg.name)}
                onMouseEnter={() => setSelectedIndex(i)}
              >
                <span class="result-name">{pkg.name}</span>
                {pkg.summary && <span class="result-summary">{pkg.summary}</span>}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
