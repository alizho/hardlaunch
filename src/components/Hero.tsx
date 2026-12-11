import { useLayoutEffect, useRef, type RefObject } from "react";
import { BalloonField } from "./BalloonField";
import { Clouds } from "./Clouds";
import { THUMBNAIL_LAYOUT } from "../data/content";
import { GridThumbnails, HeroThumbnails } from "./CyclingMedia";
import { MediaShowcase } from "./MediaShowcase";
import { Socials } from "./Socials";
import { Tagline } from "./Tagline";

// The clouds cover this fraction of the scroll distance less than the content
// does, so the blue lingers while the content moves past it.
const BACKGROUND_LAG = 0.4;

export function Hero({ logoRef }: { logoRef: RefObject<HTMLElement | null> }) {
  const heroRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const hero = heroRef.current;
    // The cloud layer (Clouds.tsx).
    const background = hero?.querySelector<HTMLElement>(":scope > .hero-white");
    if (!hero || !background) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    const apply = () => {
      frame = 0;
      const scrolled = Math.min(Math.max(window.scrollY, 0), hero.offsetHeight);
      background.style.transform = `translate3d(0, ${(scrolled * BACKGROUND_LAG).toFixed(1)}px, 0)`;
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
  }, []);

  return (
    <section id="top" className="hero" ref={heroRef}>
      <div className="hero-bg" aria-hidden="true" />
      <Clouds />
      <div className="riso-grain" aria-hidden="true" />
      <div className="hero-content">
        <Socials />
        <Tagline />
      </div>
      <div className="hero-grid" data-layout={THUMBNAIL_LAYOUT}>
        {THUMBNAIL_LAYOUT === "media" ? (
          <MediaShowcase />
        ) : THUMBNAIL_LAYOUT === "feature" ? (
          <HeroThumbnails />
        ) : (
          <GridThumbnails columns={THUMBNAIL_LAYOUT === "grid-2x2" ? 2 : 3} />
        )}
      </div>
      {THUMBNAIL_LAYOUT === "media" && (
        <>
          <Clouds front className="front-clouds" />
          <Clouds front className="top-clouds" />
        </>
      )}
      <BalloonField heroRef={heroRef} logoRef={logoRef} />
    </section>
  );
}
