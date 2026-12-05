import { useEffect, useRef, useState } from "react";
import { Cursor } from "./components/Cursor";
import { Footer } from "./components/Footer";
import { Hero } from "./components/Hero";
import { Launches } from "./components/Launches";
import { Logo } from "./components/Logo";
import { RisoPanel } from "./components/RisoPanel";
import { Sidebar, type Section } from "./components/Sidebar";
import { SoundToggle } from "./components/SoundToggle";
import { TopBlur } from "./components/TopBlur";
import { isIntroPending, playIntro } from "./lib/intro";
import { RISO_PANEL } from "./lib/riso";

export function App() {
  const [active, setActive] = useState<Section>("hero");
  const logoRef = useRef<HTMLHeadingElement>(null);
  const [revealed, setRevealed] = useState(() => !isIntroPending());

  useEffect(() => {
    if (isIntroPending()) return playIntro(() => setRevealed(true));
  }, []);

  useEffect(() => {
    const launches = document.getElementById("launches");
    if (!launches) return;
    // The section crossing the middle of the viewport is the current one.
    const update = () =>
      setActive(launches.getBoundingClientRect().top <= window.innerHeight / 2 ? "launches" : "hero");
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <>
      <TopBlur />
      <Logo logoRef={logoRef} />
      <Sidebar active={active} />
      <SoundToggle />
      <main>
        <Hero logoRef={logoRef} revealed={revealed} />
        <Launches />
      </main>
      <Footer />
      {RISO_PANEL && <RisoPanel />}
      <Cursor />
    </>
  );
}
