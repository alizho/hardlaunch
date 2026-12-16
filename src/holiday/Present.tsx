import { useEffect, useRef, useState } from "react";
import { GiftScene, supportsWebGL } from "./gift/GiftScene";
import { LOGOS } from "./logos";

type Phase = "wrapped" | "unwrapping" | "fading";

declare global {
  interface Window {
    __gift?: GiftScene;
  }
}

export function Present({
  onUntie,
  onOpen,
  onDone,
}: {
  onUntie?: () => void;
  onOpen: () => void;
  onDone: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<GiftScene | null>(null);
  const [phase, setPhase] = useState<Phase>("wrapped");
  const [ready, setReady] = useState(false);
  const handlers = useRef({ onUntie, onOpen, onDone });
  handlers.current = { onUntie, onOpen, onDone };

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
        onUntie: () => {
          setPhase("unwrapping");
          handlers.current.onUntie?.();
        },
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

    return () => {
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
      <div className="present-hint">
        <p>Grab a ribbon end and pull</p>
        <button type="button" className="hl-button hl-button-white" onClick={() => sceneRef.current?.pull()}>
          Pull the ribbon
        </button>
      </div>
    </div>
  );
}
