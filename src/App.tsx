import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Cursor } from "./components/Cursor";
import { Footer } from "./components/Footer";
import { Hero } from "./components/Hero";
import { Launches } from "./components/Launches";
import { Logo } from "./components/Logo";
import { RisoPanel } from "./components/RisoPanel";
import { Sky, syncSkyLift } from "./components/Sky";
import { Sidebar, type Section } from "./components/Sidebar";
import { SoundToggle } from "./components/SoundToggle";
import { BottomBlur } from "./components/BottomBlur";
import { TopBlur } from "./components/TopBlur";
import { isIntroPending, playIntro } from "./lib/intro";
import { RISO_PANEL } from "./lib/riso";
import { parseRoute, useHeading, usePath } from "./lib/route";
import { AboutPage } from "./pages/About";
import { BlogIndex, BlogPost } from "./pages/Blog";

// Live tuning controls, in development only (see DevDials.tsx).
const DevDials = import.meta.env.DEV ? lazy(() => import("./components/DevDials")) : null;

export function App() {
  const route = parseRoute(usePath());
  const home = route.page === "home";
  // The logo can grow to full size only on the home page, and not while the
  // page is on its way somewhere else: leaving the home page, or gliding down
  // it to an anchor (Launches).
  const heading = useHeading();
  const headingHome = !heading.includes("#") && parseRoute(heading).page === "home";
  // The clouds sit higher on the blog and about pages; they move as soon as a
  // page change heads there (or back), sliding into place as part of it.
  const lifted = parseRoute(heading.split("#")[0]).page !== "home";
  const firstLift = useRef(true);
  useLayoutEffect(() => {
    if (lifted) document.documentElement.dataset.sky = "lifted";
    else delete document.documentElement.dataset.sky;
    // In place on first load; a glide on every change after that.
    syncSkyLift(!firstLift.current);
    firstLift.current = false;
  }, [lifted]);
  const [section, setSection] = useState<Section>("hero");
  const logoRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (isIntroPending()) return playIntro();
  }, []);

  useEffect(() => {
    document.title = home ? "Hard Launch" : `${route.page === "about" ? "About" : "Blog"} — Hard Launch`;
  }, [home, route.page]);

  // On the home page, the section crossing the middle of the viewport is the
  // current one.
  useEffect(() => {
    const launches = home && document.getElementById("launches");
    if (!launches) return;
    const update = () =>
      setSection(launches.getBoundingClientRect().top <= window.innerHeight / 2 ? "launches" : "hero");
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [home]);

  // Everything outside <main> stays put between pages: the sky moves into the
  // new page (Sky.tsx), the logo shrinks or grows to its place, and only the
  // page's own content fades over (see navigate in lib/route.ts).
  return (
    <>
      <Sky logoRef={logoRef} />
      <TopBlur />
      <BottomBlur />
      <Logo logoRef={logoRef} compact={!home || !headingHome} />
      <Sidebar active={home ? section : route.page === "about" ? "about" : "blog"} />
      <SoundToggle />
      {home ? (
        <main>
          <Hero />
          <Launches />
        </main>
      ) : (
        <main className="page">
          {route.page === "about" ? <AboutPage /> : route.page === "blog" ? <BlogIndex /> : <BlogPost slug={route.slug} />}
        </main>
      )}
      <Footer />
      {RISO_PANEL && <RisoPanel />}
      <Cursor />
      {DevDials && (
        <Suspense fallback={null}>
          <DevDials />
        </Suspense>
      )}
    </>
  );
}
