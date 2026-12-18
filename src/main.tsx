import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { prepareIntro } from "./lib/intro";
import { initRiso } from "./lib/riso";
import "./styles.css";

// Temporary, for tracking down logos that vanish on iOS: `?off=blend,shadow`
// switches off one or more rendering features (see "Diagnostics" in styles.css).
for (const name of new URLSearchParams(location.search).get("off")?.match(/[a-z]+/g) ?? []) {
  document.documentElement.classList.add(`off-${name}`);
}

// hardlaunch.company/holidays serves the holiday page.
const isHoliday = /^\/holidays\/?$/.test(location.pathname);

// Loaded on its own so the main site never ships the holiday code or styles.
const Holiday = lazy(() => import("./holiday/Holiday").then((m) => ({ default: m.Holiday })));

if (!isHoliday) {
  prepareIntro();
  initRiso();
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isHoliday ? (
      <Suspense fallback={null}>
        <Holiday />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
