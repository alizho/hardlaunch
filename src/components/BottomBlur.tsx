import { useEffect, useRef } from "react";

// The blur fades out as the end of the page comes up: full strength while at
// least FADE_OVER px of the page is still below the screen, clear at the very
// bottom, where there's nothing left to scroll to.
const FADE_OVER = 320;

// A fixed band across the bottom of the screen, the top blur (TopBlur.tsx)
// turned upside down: what's still to come blurs under it, more toward the
// bottom edge. Styled in styles.css (.bottom-blur).
export function BottomBlur() {
  const band = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = band.current;
    if (!el) return;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const below = document.documentElement.scrollHeight - (window.scrollY + window.innerHeight);
      const t = Math.min(1, Math.max(0, below / FADE_OVER));
      // Eased, and scaling the blur rather than the band's opacity, as at the top.
      el.style.setProperty("--strength", (t * t * (3 - 2 * t)).toFixed(3));
    };
    const request = () => {
      frame ||= requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    // The page grows and shrinks too (directory rows opening, media loading).
    const resize = new ResizeObserver(request);
    resize.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      resize.disconnect();
    };
  }, []);

  return (
    <div className="bottom-blur" ref={band} aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}
