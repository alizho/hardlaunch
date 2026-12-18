import { useEffect, useRef, useState, type CSSProperties } from "react";

// The line under the logo. The earlier version, with hover previews on
// "videos, design, sites, events, marketing", is in git history (main).
// `below`: the "media" layout's version, larger and in blue, under the cards
// and above the directory. It blur-fades in line by line once scrolled to.
export function Tagline({ below = false }: { below?: boolean }) {
  if (below) return <TaglineBelow />;
  return (
    <p className="tagline">
      We get the world rooting for you
      <br />
      through whatever it takes.
    </p>
  );
}

const LINES = [
  "We get the world rooting for you through",
  "videos, design, sites, events, marketing,",
  "& whatever else it takes.",
];

// Shown once its top is this far up from the bottom of the screen, as a share
// of the screen's height.
const REVEAL_AT = 0.35;

function TaglineBelow() {
  const ref = useRef<HTMLParagraphElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || shown) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setShown(true);
        observer.disconnect();
      },
      { rootMargin: `0px 0px -${REVEAL_AT * 100}% 0px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown]);

  return (
    <p className="tagline tagline-below" ref={ref} data-shown={shown || undefined}>
      {LINES.map((line, i) => (
        <span key={i} className="tagline-line" style={{ "--line": i } as CSSProperties}>
          {line}
        </span>
      ))}
    </p>
  );
}
