import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react";

export type Section = "hero" | "launches" | "blog" | "about";
import { onLinkClick } from "../lib/route";

type Item = { icon: string; label: string; ariaLabel: string; href?: string; section?: Section };

const ITEMS: Item[] = [
  { icon: "launches", label: "Launches", ariaLabel: "Launches", href: "/#launches", section: "launches" },
  { icon: "news", label: "Blog", ariaLabel: "Blog", href: "/blog", section: "blog" },
  { icon: "about", label: "About", ariaLabel: "About", href: "/about", section: "about" },
];

export function Sidebar({ active }: { active: Section }) {
  // The row being hovered (or keyboard-focused), if any.
  const [hovered, setHovered] = useState<number | null>(null);
  // Each label's width, for sizing the pill to it.
  const [widths, setWidths] = useState<number[]>([]);
  const navRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const measure = () =>
      setWidths(
        [...(navRef.current?.querySelectorAll<HTMLElement>(".nav-label") ?? [])].map((label) => label.offsetWidth),
      );
    measure();
    // The labels change width once the web font arrives.
    document.fonts?.ready.then(measure);
  }, []);

  // One pill for the whole menu, so it can slide from item to item. It rests on
  // the current section and follows the pointer while the menu is hovered.
  const current = ITEMS.findIndex((item) => item.section === active);
  const index = hovered ?? current;
  const visible = index >= 0;

  // Slide between rows only when the pill was already showing; otherwise it
  // grows in where it is.
  const wasVisible = useRef(false);
  const lastIndex = useRef(Math.max(index, 0));
  const moving = visible && wasVisible.current;
  useEffect(() => {
    wasVisible.current = visible;
    if (visible) lastIndex.current = index;
  });
  // While fading out, stay on the row it was on.
  const row = visible ? index : lastIndex.current;

  const hide = () => setHovered(null);

  return (
    <nav
      ref={navRef}
      className="sidebar"
      aria-label="Main"
      data-hovering={hovered !== null}
      onPointerLeave={hide}
    >
      <span
        className="nav-pill"
        aria-hidden="true"
        data-visible={visible}
        data-moving={moving}
        style={{
          width: `calc(8.4rem + ${widths[row] ?? 0}px)`,
          transform: `translateY(calc(${row} * var(--nav-row)))`,
        }}
      />
      {ITEMS.map((item, index) => {
        const shared = {
          className: "nav-item",
          "aria-label": item.ariaLabel,
          "data-shown": visible && row === index,
          onPointerEnter: (e: PointerEvent<HTMLElement>) => {
            if (e.pointerType === "mouse") setHovered(index);
          },
          onFocus: (e: FocusEvent<HTMLElement>) => {
            if (e.currentTarget.matches(":focus-visible")) setHovered(index);
          },
          onBlur: hide,
        };
        const content = (
          <>
            <span className="nav-icons" aria-hidden="true">
              <img className={`nav-icon nav-icon-${item.icon}`} src={`/assets/hero/nav-${item.icon}.svg`} alt="" />
            </span>
            <span className="nav-label" aria-hidden="true">{item.label}</span>
          </>
        );
        return item.href ? (
          <a key={item.icon} {...shared} href={item.href} onClick={onLinkClick} aria-current={active === item.section ? "true" : undefined}>
            {content}
          </a>
        ) : (
          <span key={item.icon} {...shared} role="link" aria-disabled="true">
            {content}
          </span>
        );
      })}
    </nav>
  );
}
