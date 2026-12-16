import { useEffect, useState } from "react";
import { Cursor } from "../components/Cursor";
import { ClaimForm } from "./ClaimForm";
import { GlobeIntro } from "./GlobeIntro";
import { LOGOS } from "./logos";
import { Present } from "./Present";
import { Snow } from "./Snow";
import { SnowCap } from "./SnowCap";
import "./holiday.css";

export function Holiday() {
  const [opened, setOpened] = useState(false);
  const [wrapped, setWrapped] = useState(true);
  // The snow globe shows when the wrapping comes off, and goes when the view
  // has zoomed into it.
  const [unwrapped, setUnwrapped] = useState(false);
  const [globe, setGlobe] = useState(true);

  useEffect(() => {
    document.title = "Happy holidays from Hard Launch";
  }, []);

  return (
    <>
      <main className="holiday" data-opened={opened}>
        <div className="holiday-top">
          <header className="holiday-header">
            <a href="https://hardlaunch.company" aria-label="Hard Launch">
              <img src="/holiday/wordmark-3d.svg" alt="" width={264} height={113} />
              <SnowCap />
            </a>
          </header>

          <section className="holiday-intro">
            <h1 className="holiday-title">Happy holidays</h1>
            <p className="holiday-lede">
              Thanks for rooting for us this year. Tell us where to send yours and pick a size.
            </p>
          </section>
        </div>
        <Snow />

        <ClaimForm />

        <footer className="holiday-footer">
          <span className="holiday-mark" aria-hidden="true" />
          <span>Hard Launch · {new Date().getFullYear()}</span>
        </footer>
      </main>

      {globe && (
        <GlobeIntro
          logos={LOGOS}
          active={unwrapped}
          clear={!wrapped}
          onEnter={() => setOpened(true)}
          onDone={() => setGlobe(false)}
        />
      )}
      {wrapped && <Present
          onUntie={() => setUnwrapped(true)}
          onOpen={() => setUnwrapped(true)}
          onDone={() => setWrapped(false)}
        />}
      <Cursor />
    </>
  );
}
