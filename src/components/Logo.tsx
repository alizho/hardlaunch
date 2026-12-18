import { useLayoutEffect, useRef, type MouseEvent, type RefObject } from "react";
import { useFollow } from "../lib/useFollow";
import { onHoverOffSfx, onHoverSfx } from "../lib/sfx";
import { shineLogo } from "../lib/shine";
import { navigate } from "../lib/route";

// What the balloons do once the intro lets them go:
//   "orbit": they circle the logo and text at the top of the page, float up
//            when it scrolls, and circle again when it scrolls back.
//   "float": they rise to the top and float there, whatever the scroll.
export const BALLOON_DEFAULT: "orbit" | "float" = "float";

// Scrolling shrinks the logo from above the tagline into the top of the screen,
// beside the side menu. All lengths are in rem (1rem = 10 design px). `end`
// matches the side menu's margin.
const DESKTOP = { start: 6.129, end: 2.4, scale: 0.46, distance: 30 };
const PHONE = { start: 7.5, end: 1.2, scale: 0.56, distance: 16 };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// `compact`: the blog and about pages, where the logo stays tucked into the
// top and a click goes home.
export function Logo({
  logoRef: givenRef,
  compact = false,
}: {
  logoRef?: RefObject<HTMLHeadingElement | null>;
  compact?: boolean;
}) {
  const ownRef = useRef<HTMLHeadingElement>(null);
  const logoRef = givenRef ?? ownRef;
  const { hitRef, targetRef } = useFollow<HTMLAnchorElement, HTMLSpanElement>(0.5);

  useLayoutEffect(() => {
    const el = logoRef.current;
    if (!el) return;
    const phone = matchMedia("(max-width: 899px)");
    let frame = 0;

    const apply = () => {
      frame = 0;
      const config = phone.matches ? PHONE : DESKTOP;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const linear = compact ? 1 : Math.min(1, Math.max(0, window.scrollY / (config.distance * rem)));
      const eased = linear * linear * (3 - 2 * linear);
      const y = lerp(config.start, config.end, eased) * rem;
      const scale = lerp(1, config.scale, eased);
      el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    };
    const request = () => {
      frame ||= requestAnimationFrame(apply);
    };

    apply();
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
    };
  }, [logoRef, compact]);

  // A click goes back to the top of the page, and light crosses the logo
  // (see lib/shine.ts).
  const onClick = (e: MouseEvent) => {
    e.preventDefault();
    if (compact) return navigate("/");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    shineLogo();
  };

  return (
    <h1 className="site-logo" ref={logoRef}>
      <a
        href={compact ? "/" : "#top"}
        aria-label={compact ? "Hard Launch, home" : "Hard Launch, back to top"}
        ref={hitRef}
        onClick={onClick}
        onPointerEnter={onHoverSfx}
        onPointerLeave={onHoverOffSfx}
      >
        {/* The art and the light over it lean toward the cursor together. */}
        <span className="logo-art" ref={targetRef}>
          <img src="/assets/hero/logo.svg" alt="" draggable={false} />
          <span className="logo-shine" aria-hidden="true">
            <span />
            <span />
          </span>
        </span>
      </a>
    </h1>
  );
}
