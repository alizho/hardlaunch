import { useEffect, useState } from "react";
import { Cursor } from "../components/Cursor";
import { ClaimForm } from "./ClaimForm";
import { BlueHeart } from "./BlueHeart";
import { Present } from "./Present";
import { Snow } from "./Snow";
import { SnowCap } from "./SnowCap";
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
              <SnowCap />
            </a>
          </header>

          <section className="holiday-intro">
            <h1 className="holiday-title">Happy holidays</h1>
            <p className="holiday-lede">
              Thank you for believing in and rooting for us this year. We wouldn’t be here without your
              support and we wanted to thank the special people in our lives by sending you a small token
              of appreciation. We can’t wait to have the best 2027 with you!{" "}
              <BlueHeart />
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
