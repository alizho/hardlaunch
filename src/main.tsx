import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { prepareIntro } from "./lib/intro";
import "./styles.css";

// hardlaunch.company/holidays serves the holiday page.
const isHoliday = /^\/holidays\/?$/.test(location.pathname);

// Loaded on its own so the main site never ships the holiday code or styles.
const Holiday = lazy(() => import("./holiday/Holiday").then((m) => ({ default: m.Holiday })));

if (!isHoliday) prepareIntro();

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
