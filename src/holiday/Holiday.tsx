import { useEffect, useState } from "react";
import { Cursor } from "../components/Cursor";
import { ClaimForm } from "./ClaimForm";
import { Present } from "./Present";
import { Snow } from "./Snow";
import "./holiday.css";

export function Holiday() {
  const [opened, setOpened] = useState(false);
  const [wrapped, setWrapped] = useState(true);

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
              <img className="holiday-snowcap" src="/holiday/wordmark-snow.svg" alt="" width={272} height={121} />
            </a>
          </header>

          <section className="holiday-intro">
            <p className="holiday-kicker">
              <span className="holiday-pill">Happy holidays</span>
            </p>
            <h1 className="holiday-title">We made you merch</h1>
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

      {wrapped && <Present onOpen={() => setOpened(true)} onDone={() => setWrapped(false)} />}
      <Cursor />
    </>
  );
}
