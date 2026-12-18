import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ALL_COLORS, CATEGORY_COLORS, POSTS, dayOf, monthOf } from "../data/pages";
import { onLinkClick } from "../lib/route";
import { RowOutline, useRowOutline } from "../lib/rowOutline";
import { onHoverOffSfx, onHoverSfx } from "../lib/sfx";
import { PageHeader } from "./PageHeader";

const FILTERS = ["All", "Essay", "Case study", "Playbook", "News"] as const;
type Filter = (typeof FILTERS)[number];

const LABELS: Record<Filter, string> = {
  All: "All",
  Essay: "Essays",
  "Case study": "Case studies",
  Playbook: "Playbooks",
  News: "News",
};

// Picking a filter pops its pill out of the row on the right and into the
// plate, while the one it replaces pops out of the plate and back into the
// row. Nothing travels across: each pill shrinks away where it was and grows
// in where it lands, on the site's spring. React draws the pills in their new
// places straight away, so the ones leaving are copies left where the old ones
// were (measured just before the change). The pills staying in the row slide
// over to close up, and the plate stretches or shrinks to fit its new pill.
const POP_OUT = 180;
const POP_IN = 560;
const POP_DELAY = 90; // the new pills grow in just as the old ones vanish

type Ghost = { node: HTMLElement; rect: DOMRect; opacity: string };

function usePillMoves(filter: Filter, setFilter: (name: Filter) => void) {
  const bar = useRef<HTMLDivElement>(null);
  const before = useRef<{
    pills: Map<string, DOMRect>;
    plate: number;
    focused: boolean;
    ghosts: Ghost[];
    leaving: string[];
  } | null>(null);

  const choose = (name: Filter) => {
    if (name === filter || !bar.current) return;
    const pills = new Map<string, DOMRect>();
    const ghosts: Ghost[] = [];
    // Not the copies still popping out from a click a moment ago.
    bar.current.querySelectorAll<HTMLElement>(".blog-filter:not([aria-hidden])").forEach((el) => {
      const key = el.dataset.name ?? "";
      const rect = el.getBoundingClientRect();
      pills.set(key, rect);
      // The two pills changing places leave a copy behind to pop out.
      if (key === name || key === filter) {
        ghosts.push({ node: el.cloneNode(true) as HTMLElement, rect, opacity: getComputedStyle(el).opacity });
      }
    });
    const plate = bar.current.querySelector<HTMLElement>(".blog-plate")?.offsetWidth ?? 0;
    const focused = !!document.activeElement?.closest(".blog-filters");
    before.current = { pills, plate, focused, ghosts, leaving: [name, filter] };
    setFilter(name);
  };

  useLayoutEffect(() => {
    const was = before.current;
    const el = bar.current;
    before.current = null;
    if (!was || !el) return;
    // The chosen pill was redrawn in the plate, so keyboard focus goes with it.
    if (was.focused) el.querySelector<HTMLElement>(".blog-plate .blog-filter")?.focus({ preventScroll: true });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const spring = getComputedStyle(document.documentElement).getPropertyValue("--ease-spring").trim() || "ease-out";

    // Out: the copies, where the pills were, shrink and fade away.
    const origin = el.getBoundingClientRect();
    for (const { node, rect, opacity } of was.ghosts) {
      node.removeAttribute("aria-pressed");
      node.setAttribute("aria-hidden", "true");
      node.tabIndex = -1;
      Object.assign(node.style, {
        position: "absolute",
        left: `${rect.left - origin.left}px`,
        top: `${rect.top - origin.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        margin: "0",
        pointerEvents: "none",
        zIndex: "2",
      });
      el.appendChild(node);
      node
        .animate(
          [
            { transform: "scale(1)", opacity },
            { transform: "scale(0.5)", opacity: "0" },
          ],
          { duration: POP_OUT, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
        )
        .finished.then(() => node.remove(), () => node.remove());
    }

    el.querySelectorAll<HTMLElement>(".blog-filter:not([aria-hidden])").forEach((pill) => {
      const key = pill.dataset.name ?? "";
      if (was.leaving.includes(key)) {
        // In: grown from nothing where it lands, a little past full size and back.
        pill.animate(
          [
            { transform: "scale(0.3)", opacity: 0 },
            { transform: "scale(1)", opacity: getComputedStyle(pill).opacity },
          ],
          { duration: POP_IN, delay: POP_DELAY, easing: spring, fill: "backwards" },
        );
        return;
      }
      // The rest of the row closes up around the change.
      const from = was.pills.get(key);
      if (!from) return;
      const dx = from.left - pill.getBoundingClientRect().left;
      if (Math.abs(dx) < 0.5) return;
      pill.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: 480, easing: spring });
    });

    const plate = el.querySelector<HTMLElement>(".blog-plate");
    if (plate && was.plate && plate.offsetWidth !== was.plate) {
      plate.animate([{ width: `${was.plate}px` }, { width: `${plate.offsetWidth}px` }], {
        duration: 520,
        easing: spring,
      });
    }
  }, [filter]);

  return { bar, choose };
}

// The list is laid out like the launches directory, on the same grid and with
// the same dotted outline following the hovered row (lib/rowOutline.tsx).
export function BlogIndex() {
  const [filter, setFilter] = useState<Filter>("All");
  const list = filter === "All" ? POSTS : POSTS.filter((post) => post.category === filter);
  const { outline, trackPointer, enterRow, leaveList } = useRowOutline();
  const { bar, choose } = usePillMoves(filter, setFilter);

  const pill = (name: Filter) => {
    const { pill, ink } = name === "All" ? ALL_COLORS : CATEGORY_COLORS[name];
    return (
      <button
        key={name}
        type="button"
        className="tag blog-filter"
        data-name={name}
        style={{ "--pill": pill, "--pill-fg": ink } as CSSProperties}
        aria-pressed={filter === name}
        onClick={() => choose(name)}
        onPointerEnter={onHoverSfx}
        onPointerLeave={onHoverOffSfx}
      >
        {LABELS[name]}
      </button>
    );
  };

  return (
    <>
      <PageHeader />

      <section className="page-body">
        <div className="launches-table blog-table">
          {/* The filters. The chosen one sits in a white plate like the
              landing page's card labels (.media-plate), after a plain "Posts"
              label; the rest wait along the right. Picking one pops it into
              the plate and sends the last one back out (usePillMoves). */}
          <div className="blog-filters" ref={bar} role="group" aria-label="Filter posts">
            <div className="media-plate blog-plate">
              <span className="blog-plate-label">Posts</span>
              {pill(filter)}
            </div>
            <div className="blog-others">{FILTERS.filter((name) => name !== filter).map(pill)}</div>
          </div>

          {/* A new list per filter: its rows come in one after another (see
              .blog-row), and the outline doesn't linger around a row that has
              moved out from under a still pointer. */}
          <ul key={filter} className="launch-list blog-list" onPointerMove={trackPointer} onPointerLeave={leaveList}>
            {list.map((post, i) => (
              <li
                key={post.slug}
                className="blog-row"
                style={{ "--i": i } as CSSProperties}
                onPointerEnter={enterRow}
              >
                <a className="launch-head blog-head" href={`/blog/${post.slug}`} onClick={onLinkClick}>
                  <span className="blog-title">{post.title}</span>
                  <span className="blog-cat">{post.category}</span>
                  <span className="blog-min">{post.minutes} min</span>
                  <span className="launch-date">{monthOf(post)}</span>
                </a>
              </li>
            ))}
            <RowOutline outline={outline} />
          </ul>
        </div>
      </section>
    </>
  );
}

export function BlogPost({ slug }: { slug: string }) {
  const index = POSTS.findIndex((post) => post.slug === slug);
  const post = POSTS[index];

  if (!post) {
    return (
      <>
        <PageHeader
          kicker={
            <a href="/blog" onClick={onLinkClick}>
              Blog
            </a>
          }
          title="Post not found"
        />
        <section className="page-body">
          <a className="page-back" href="/blog" onClick={onLinkClick}>
            ← All posts
          </a>
        </section>
      </>
    );
  }

  const next = POSTS[(index + 1) % POSTS.length];

  return (
    <>
      <PageHeader
        narrow
        kicker={
          <a href="/blog" onClick={onLinkClick}>
            Blog
          </a>
        }
        title={post.title}
      >
        {/* Under the title and lined up with it: the day, reading time and
            author on a white plate like the blog's filters, so they read
            against the sky, with the post's category pill inset at its right. */}
        <p className="media-plate post-meta">
          <span className="post-details">
            <span>{dayOf(post)}</span>
            <span>{post.minutes} min read</span>
            <span>By {post.author}</span>
          </span>
          <span
            className="tag post-tag"
            style={{ "--pill": CATEGORY_COLORS[post.category].pill, "--pill-fg": CATEGORY_COLORS[post.category].ink } as CSSProperties}
          >
            {post.category}
          </span>
        </p>
      </PageHeader>

      <article className="page-body post">
        <div className="post-body">
          {post.body.map((block, i) =>
            block.kind === "h2" ? <h3 key={i}>{block.text}</h3> : <p key={i}>{block.text}</p>,
          )}
        </div>

        <a
          className="post-next"
          href={`/blog/${next.slug}`}
          onClick={onLinkClick}
          onPointerEnter={onHoverSfx}
          onPointerLeave={onHoverOffSfx}
        >
          <span className="post-next-label">Next post</span>
          <span className="post-next-title">{next.title}</span>
          <span className="post-next-arrow" aria-hidden="true">→</span>
        </a>
      </article>
    </>
  );
}
