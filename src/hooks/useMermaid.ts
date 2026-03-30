import { useEffect } from "preact/hooks";

declare global {
  interface Window {
    mermaid?: {
      run: (options: { querySelector: string }) => void;
    };
  }
}

export function useMermaid(ref: preact.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!ref.current || !window.mermaid) return;
    const timer = setTimeout(() => {
      window.mermaid!.run({ querySelector: ".mermaid" });
    }, 0);
    return () => clearTimeout(timer);
  });
}
