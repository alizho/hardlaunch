import { Clouds } from "./Clouds";
import { THUMBNAIL_LAYOUT } from "../data/content";
import { GridThumbnails, HeroThumbnails } from "./CyclingMedia";
import { MediaShowcase } from "./MediaShowcase";
import { SkySlot } from "./Sky";
import { Socials } from "./Socials";
import { Tagline } from "./Tagline";

export function Hero() {
  return (
    <section id="top" className="hero">
      <SkySlot />
      <div className="hero-content">
        <Socials />
        {THUMBNAIL_LAYOUT !== "media" && <Tagline />}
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
          <Tagline below />
          <Clouds front className="front-clouds" />
          <Clouds front className="top-clouds" />
        </>
      )}
    </section>
  );
}
