import { useEffect, useRef, useState } from "react";
import { GiftScene, supportsWebGL } from "./gift/GiftScene";

// The ribbon is printed with the client logos, the same ones that float on
// the main site. The ".directory" variants are flat versions for the list.
const LOGOS = Object.entries(
  import.meta.glob<string>("../assets/logos/*.svg", { query: "?url", import: "default", eager: true }),
)
  .filter(([path]) => !path.endsWith(".directory.svg"))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);

type Phase = "wrapped" | "unwrapping" | "fading";

declare global {
  interface Window {
    __gift?: GiftScene;
  }
}

export function Present({ onOpen, onDone }: { onOpen: () => void; onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<GiftScene | null>(null);
  const [phase, setPhase] = useState<Phase>("wrapped");
  const [ready, setReady] = useState(false);
  const cueRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onOpen, onDone });
  handlers.current = { onOpen, onDone };

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("is-wrapped");
    const canvas = canvasRef.current;
    const skip = () => {
      handlers.current.onOpen();
      handlers.current.onDone();
      return () => root.classList.remove("is-wrapped");
    };

    // No WebGL: go straight to the page.
    if (!canvas || !supportsWebGL()) return skip();

    let scene: GiftScene;
    try {
      scene = new GiftScene(canvas, LOGOS, {
        onReady: () => setReady(true),
        onUntie: () => setPhase("unwrapping"),
        onOpen: () => handlers.current.onOpen(),
        onFade: () => setPhase("fading"),
        onDone: () => handlers.current.onDone(),
      });
    } catch (error) {
      console.error(error);
      return skip();
    }
    sceneRef.current = scene;
    if (import.meta.env.DEV) window.__gift = scene;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) scene.pull();

    // The "Pull me" tag sits just past the right tail's end and points the way to pull.
    let cueFrame = 0;
    const placeCue = () => {
      cueFrame = requestAnimationFrame(placeCue);
      const tag = cueRef.current;
      if (!tag) return;
      const cue = scene.pullCue();
      if (!cue) {
        tag.dataset.hidden = "";
        return;
      }
      const away = 64;
      const margin = 70;
      const x = Math.min(innerWidth - margin, Math.max(margin, cue.x + cue.dx * away));
      const y = Math.min(innerHeight - 40, Math.max(40, cue.y + cue.dy * away));
      tag.style.transform = `translate(${x}px, ${y}px)`;
      tag.style.setProperty("--dx", cue.dx.toFixed(3));
      tag.style.setProperty("--dy", cue.dy.toFixed(3));
      tag.style.setProperty("--angle", `${Math.atan2(cue.dy, cue.dx)}rad`);
    };
    placeCue();

    return () => {
      cancelAnimationFrame(cueFrame);
      root.classList.remove("is-wrapped");
      scene.dispose();
      sceneRef.current = null;
      if (window.__gift === scene) delete window.__gift;
    };
  }, []);

  return (
    <div className="present" data-phase={phase} data-ready={ready ? "" : undefined}>
      <canvas
        ref={canvasRef}
        className="present-canvas"
        role="img"
        aria-label="Blue wrapping paper tied with a silver bow"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            sceneRef.current?.pull();
          }
        }}
      />
      <div ref={cueRef} className="present-cue" aria-hidden="true">
        <div className="present-cue-tag">
          <svg className="present-cue-arrow" viewBox="0 0 24 24" width="18" height="18">
            <path d="M4 12h14M12 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Pull me
        </div>
      </div>
      <div className="present-hint">
        <p>Grab a ribbon end and pull</p>
        <button type="button" className="hl-button hl-button-white" onClick={() => sceneRef.current?.pull()}>
          Pull the ribbon
        </button>
      </div>
    </div>
  );
}
