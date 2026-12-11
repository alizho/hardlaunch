/// <reference types="vite/client" />
// Turns the `companies` list into what the balloons and the directory render.
import { companies, type Company, type Point } from "../data/content";

const FIGMA_WIDTH = 1728;
const BALLOON_RANGE: Point = [60, 120]; // longest side a logo can keep as exported
const BALLOON_FALLBACK = 90; // longest side of a logo rescaled into range
const DIRECTORY_SCALE = 0.3608; // directory logo width, relative to the balloon
const PHONE_BALLOON_SCALE = 0.58; // matches --balloon-scale in styles.css
const SEARCH_STEP = 15;

// The areas auto-placed balloons can use, in design px around the centered logo.
const SCATTER_AREA = { x: 445, top: -250, bottom: 225, logo: [198, 84] as Point };
const PHONE_SCATTER_AREA = { x: 183, top: -265, bottom: 255, logo: [130, 60] as Point };
const HOME_BAND = 40; // how far below the top edge a balloon can start
const HEADER_LOGO: Point = [732, 996]; // left and right edges of the logo in the header

export type BalloonDef = {
  id: string;
  src: string;
  x: number;
  y: number;
  w: number;
  h: number;
  link?: string;
  // Intro only: where this balloon sits relative to the centered logo, in design px.
  scatter: Point;
  scatterPhone: Point;
};

export type Media = { kind: "image" | "video"; src: string; alt: string; caption: string };

// "../assets/media/acme/02-launch-film.mp4" -> "Launch film"
const captionFromPath = (path: string) => {
  const words = (path.split("/").pop() ?? "")
    .replace(/\.[^.]+$/, "")
    .replace(/^\d+[\s._-]*/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export type Launch = Pick<Company, "id" | "name" | "date" | "color" | "link"> & {
  logo: string;
  media: Media[]; // the expanded directory row's strip, in order; empty shows gray tiles
  w: number;
  h: number;
  type: string;
  founder: string;
  blurb: string;
  backers: string[];
  website?: string;
};

// Stand-in copy for directory rows whose company hasn't filled these in yet.
const PLACEHOLDER = {
  type: "Consumer",
  founder: "Zain Javaid",
  blurb: (name: string) =>
    `${name} helps companies create task-specific models that beat foundation models at a fraction of the cost. ` +
    `Teams bring their own data, and ${name} handles the training, evaluation and deployment, so a model that fits ` +
    `the job is running in production within weeks instead of months.`,
  backers: ["a16z", "Audacious", "Abstract"],
};

type Art = { src: string; w: number; h: number };
type Circle = { x: number; y: number; r: number };

// Images and videos for each company's directory row: whatever is in
// src/assets/media/<id>/, in filename order (name them 01-…, 02-… to set it).
const mediaFiles = import.meta.glob<string>(
  "../assets/media/*/*.{png,jpg,jpeg,webp,avif,gif,mp4,webm,mov,m4v}",
  { query: "?url", import: "default", eager: true },
);
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;

function companyMedia(company: Company): Media[] {
  const prefix = `../assets/media/${company.id}/`;
  const found = Object.keys(mediaFiles)
    .filter((path) => path.startsWith(prefix))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((path): Media => {
      const caption = captionFromPath(path);
      return { kind: VIDEO.test(path) ? "video" : "image", src: mediaFiles[path], alt: caption, caption };
    });
  if (found.length) return found;
  // Nothing in the folder: fall back to `tiles` in content.ts.
  return (company.tiles ?? []).flatMap((tile) =>
    tile.src
      ? [
          {
            kind: VIDEO.test(tile.src) ? ("video" as const) : ("image" as const),
            src: tile.src,
            alt: tile.alt ?? "",
            caption: tile.caption ?? tile.alt ?? "",
          },
        ]
      : [],
  );
}

const files = import.meta.glob<string>("../assets/logos/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

function readArt(file: string): Art | undefined {
  const svg = files[`../assets/logos/${file}.svg`];
  if (svg === undefined) return undefined;
  const box = svg.match(/viewBox="([^"]+)"/)?.[1].trim().split(/[\s,]+/).map(Number);
  if (box?.length !== 4 || box.some(Number.isNaN)) throw new Error(`${file}.svg has no usable viewBox`);
  return { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, w: box[2], h: box[3] };
}

function balloonArt(id: string): Art {
  const art = readArt(id);
  if (!art) throw new Error(`Missing logo for "${id}": add src/assets/logos/${id}.svg`);
  const longest = Math.max(art.w, art.h);
  if (longest >= BALLOON_RANGE[0] && longest <= BALLOON_RANGE[1]) return art;
  const fit = BALLOON_FALLBACK / longest;
  return { ...art, w: art.w * fit, h: art.h * fit };
}

const radius = (w: number, h: number) => (w + h) / 4;

// The candidate that leaves the most room to everything already placed.
function roomiest(candidates: Point[], taken: Circle[], r: number): Point {
  let best = candidates[0];
  let bestGap = -Infinity;
  for (const [x, y] of candidates) {
    const gap = Math.min(...taken.map((t) => Math.hypot(x - t.x, y - t.y) - t.r - r));
    if (gap > bestGap) {
      bestGap = gap;
      best = [x, y];
    }
  }
  return best;
}

function homeCandidates(r: number, w: number) {
  const candidates: Point[] = [];
  for (let y = r; y <= r + HOME_BAND; y += SEARCH_STEP) {
    for (let x = w / 2; x <= FIGMA_WIDTH - w / 2; x += SEARCH_STEP) {
      if (x + r < HEADER_LOGO[0] || x - r > HEADER_LOGO[1]) candidates.push([x, y]);
    }
  }
  return candidates;
}

function scatterCandidates(area: typeof SCATTER_AREA, r: number) {
  const candidates: Point[] = [];
  for (let y = area.top; y <= area.bottom; y += SEARCH_STEP) {
    for (let x = -area.x; x <= area.x; x += SEARCH_STEP) {
      if (Math.abs(x) > area.logo[0] + r || Math.abs(y) > area.logo[1] + r) candidates.push([x, y]);
    }
  }
  return candidates;
}

function placeBalloons(): BalloonDef[] {
  const entries = companies.map((company) => {
    const art = balloonArt(company.id);
    return { company, art, r: radius(art.w, art.h) };
  });

  // Hand-placed balloons are claimed first, so auto-placed ones work around them.
  const homes = entries.flatMap(({ company: { home }, art, r }) =>
    home ? [{ x: home[0] + art.w / 2, y: home[1] + art.h / 2, r }] : [],
  );
  const claimed = (point: "scatter" | "scatterPhone", scale: number) =>
    entries.flatMap(({ company, r }) => {
      const spot = company[point];
      return spot ? [{ x: spot[0], y: spot[1], r: r * scale }] : [];
    });
  const scatters = claimed("scatter", 1);
  const phoneScatters = claimed("scatterPhone", PHONE_BALLOON_SCALE);

  const balloons = entries.map(({ company, art, r }): BalloonDef => {
    let home = company.home;
    if (!home) {
      const [x, y] = roomiest(homeCandidates(r, art.w), homes, r);
      homes.push({ x, y, r });
      home = [x - art.w / 2, y - art.h / 2];
    }
    let scatter = company.scatter;
    if (!scatter) {
      scatter = roomiest(scatterCandidates(SCATTER_AREA, r), scatters, r);
      scatters.push({ x: scatter[0], y: scatter[1], r });
    }
    let scatterPhone = company.scatterPhone;
    if (!scatterPhone) {
      const phoneR = r * PHONE_BALLOON_SCALE;
      scatterPhone = roomiest(scatterCandidates(PHONE_SCATTER_AREA, phoneR), phoneScatters, phoneR);
      phoneScatters.push({ x: scatterPhone[0], y: scatterPhone[1], r: phoneR });
    }
    return { id: company.id, link: company.link, src: art.src, x: home[0], y: home[1], w: art.w, h: art.h, scatter, scatterPhone };
  });

  // Left to right by home position, which is also the order they pop in.
  return balloons.sort((a, b) => a.x - b.x);
}

function toLaunch(company: Company): Launch {
  const { id, name, date, color, link, directoryWidth } = company;
  const own = readArt(`${id}.directory`);
  const art = own ?? balloonArt(id);
  const w = directoryWidth ?? (own ? own.w : art.w * DIRECTORY_SCALE);
  return {
    id,
    name,
    date,
    color,
    link,
    media: companyMedia(company),
    logo: art.src,
    w,
    h: (w * art.h) / art.w,
    type: company.type ?? PLACEHOLDER.type,
    founder: company.founder ?? PLACEHOLDER.founder,
    blurb: company.blurb ?? PLACEHOLDER.blurb(name),
    backers: company.backers ?? PLACEHOLDER.backers,
    website: company.website,
  };
}

export const balloons = placeBalloons();
// The directory lists the newest launches first. "YYYY-MM" sorts as text, and
// the sort is stable, so companies in the same month keep their order in content.ts.
export const launches = [...companies].sort((a, b) => b.date.localeCompare(a.date)).map(toLaunch);
