// The DialKit editor for live controls (see `useDialKit` in BalloonField.tsx).
// Development only: App.tsx loads this lazily behind import.meta.env.DEV, so
// production builds leave it and its styles out.
import { DialRoot } from "dialkit";
import "dialkit/styles.css";

export default function DevDials() {
  return <DialRoot position="bottom-right" />;
}
