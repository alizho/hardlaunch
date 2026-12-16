import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { prepareIntro } from "./lib/intro";
import "./styles.css";

// holiday.hardlaunch.company serves the holiday page. /holiday shows it on any
// other host, so it also works on localhost and preview deploys.
const isHoliday =
  location.hostname.startsWith("holiday.") || /^\/holiday\/?$/.test(location.pathname);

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
