import type { ReactNode } from "react";
import { SkySlot } from "../components/Sky";
import "./pages.css";

// The top of the blog and about pages: the same sky as the home page's hero
// (the very same layer, moved here; see Sky.tsx). A post has its title in it;
// the blog and about pages have none, so their header is shorter and the page
// starts higher, in the clouds' fade.
// `narrow`: a post, whose title sits in the same centered column as its text.
export function PageHeader({
  kicker,
  title,
  narrow = false,
  children,
}: {
  kicker?: ReactNode;
  title?: ReactNode;
  narrow?: boolean;
  children?: ReactNode;
}) {
  const bare = !kicker && !title && !children;
  return (
    <header className="page-header" data-bare={bare || undefined} data-narrow={narrow || undefined}>
      <SkySlot />
      {!bare && (
        <div className="page-header-content">
          {kicker && <p className="page-kicker">{kicker}</p>}
          {title && <h2 className="page-title">{title}</h2>}
          {children}
        </div>
      )}
    </header>
  );
}
