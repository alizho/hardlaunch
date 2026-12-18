// Everything you would normally swap lives here.
//
// To use real media, drop files in public/assets/media and replace a
// `placeholder` slide with one of these:
//   { kind: "image", src: "/assets/media/foo.jpg", caption: "Brand film" }
//   { kind: "video", src: "/assets/media/foo.mp4", caption: "Brand film" }
// Add a slide to the main thumbnail and the progress bar gains a segment.

export type Slide =
  | { kind: "image"; src: string; caption: string }
  | { kind: "video"; src: string; caption: string }
  | { kind: "placeholder"; label: string; caption: string };

export type TagColors = { bg: string; fg: string };

export type Thumbnail = {
  name: string;
  year: string;
  tag: TagColors;
  border: string;
  durationMs: number;
  slides: Slide[];
};

const placeholders = (from: number, to: number, total: number): Slide[] =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const n = from + i;
    return {
      kind: "placeholder" as const,
      label: `Placeholder ${n}/${total}`,
      caption: `Placeholder caption ${n}`,
    };
  });

// Which landing-page thumbnail layout to show:
//   "feature" — one large thumbnail with two smaller ones beside it (mainThumbnail + sideThumbnails)
//   "grid"     — six equal thumbnails, 2 rows by 3 columns (gridThumbnails)
//   "grid-2x2" — four equal thumbnails, 2 rows by 2 columns (the first four of gridThumbnails)
//   "media"    — one component per kind of work (video, zine, site, merch),
//                 scattered, each cycling through its own examples (mediaShowcase)
export type ThumbnailLayout = "feature" | "grid" | "grid-2x2" | "media";
export const THUMBNAIL_LAYOUT: ThumbnailLayout = "media";

const ghost: Thumbnail = {
  name: "Ghost",
  year: "2026",
  tag: { bg: "#ffffff", fg: "#a0a0a0" },
  border: "#c6c6c6",
  durationMs: 6000,
  slides: [{ kind: "image", src: "/assets/media/ghost.png", caption: "Launch video" }, ...placeholders(2, 7, 7)],
};

const eigen: Thumbnail = {
  name: "Eigen",
  year: "2026",
  tag: { bg: "#d7ffb1", fg: "#62ca00" },
  border: "#caffaf",
  durationMs: 5000,
  slides: [{ kind: "image", src: "/assets/media/eigen.png", caption: "Website" }, ...placeholders(2, 3, 3)],
};

const tomo: Thumbnail = {
  name: "Tomo",
  year: "2026",
  tag: { bg: "#fffc78", fg: "#b7b300" },
  border: "#f3ff74",
  durationMs: 7000,
  slides: [{ kind: "image", src: "/assets/media/tomo.png", caption: "Launch merch" }, ...placeholders(2, 3, 3)],
};

const metis: Thumbnail = {
  name: "Metis",
  year: "2026",
  tag: { bg: "#d3f5c0", fg: "#296d07" },
  border: "#c4efb0",
  durationMs: 6500,
  slides: placeholders(1, 3, 3),
};

const flora: Thumbnail = {
  name: "Flora",
  year: "2025",
  tag: { bg: "#ececec", fg: "#3d3d3d" },
  border: "#d9d9d9",
  durationMs: 6000,
  slides: [{ kind: "image", src: "/assets/media/flora.png", caption: "Launch" }, ...placeholders(2, 3, 3)],
};

const osmosis: Thumbnail = {
  name: "Osmosis",
  year: "2025",
  tag: { bg: "#c8ecff", fg: "#0086c4" },
  border: "#b5e4ff",
  durationMs: 5500,
  slides: [{ kind: "image", src: "/assets/media/osmosis.png", caption: "Launch" }, ...placeholders(2, 3, 3)],
};

const spur: Thumbnail = {
  name: "Spur",
  year: "2025",
  tag: { bg: "#ffd6de", fg: "#ff607e" },
  border: "#ffc6d1",
  durationMs: 6000,
  slides: [{ kind: "image", src: "/assets/media/spur.png", caption: "Launch" }, ...placeholders(2, 3, 3)],
};

// "feature" layout.
export const mainThumbnail: Thumbnail = ghost;
export const sideThumbnails: Thumbnail[] = [eigen, tomo];

// "grid" and "grid-2x2" layouts, in reading order (top row left to right, then
// the next row). The 2x2 grid shows only the first four.
export const gridThumbnails: Thumbnail[] = [ghost, eigen, tomo, metis, osmosis, spur];

// "media" layout: one component per kind of work, each slowly cycling through
// its own examples. An example's pills show the company it was made for.
//
// Where each component sits, in design px (rem x 10) on the 1728-wide frame:
//   x: from the centre of the page to the component's left edge
//   y: from the top of the thumbnail area (--grid-top) to the component's middle,
//      so the cards in a row share one y and sit centred on it
//   width: the component's width; its height follows from its frame
//   z: stacking, higher is in front
// offsetMs delays a component's first change, so they don't all switch at once.
// Each row keeps one even gap (50) between its cards: the top row's middle card
// sits on the centre line, and the bottom row is centred as a pair. Moving or
// resizing one card means moving its neighbours to keep the gaps.
export type MediaKind = "video" | "zine" | "site" | "merch" | "polaroid" | "placeholder";

export type MediaExample = Pick<Thumbnail, "name" | "year" | "tag"> & { slide: Slide };

export type MediaComponent = {
  kind: MediaKind;
  x: number;
  y: number;
  width: number;
  z: number;
  durationMs: number;
  offsetMs: number;
  examples: MediaExample[];
};

const example = (company: Thumbnail, slide: Slide): MediaExample => ({
  name: company.name,
  year: company.year,
  tag: company.tag,
  slide,
});

const placeholder = (company: Thumbnail, label: string): MediaExample =>
  example(company, { kind: "placeholder", label, caption: label });

// Desktop: two rows, centred on the page; the left edge lines up with the
// directory's grid (.launches-table). Site, video and zine along the top;
// merch and a second video under them. x and y are each card's top-left in
// design px from the centre of the page (phones ignore them, see styles.css).
export const mediaShowcase: MediaComponent[] = [
  {
    kind: "video",
    x: -180,
    y: 143,
    width: 345,
    z: 3,
    durationMs: 7000,
    offsetMs: 0,
    examples: [
      example(eigen, { kind: "image", src: "/assets/media/eigen.png", caption: "Launch video" }),
      example(osmosis, { kind: "image", src: "/assets/media/osmosis.png", caption: "Launch video" }),
      example(spur, { kind: "image", src: "/assets/media/spur.png", caption: "Launch video" }),
    ],
  },
  {
    kind: "zine",
    x: 235,
    y: 143,
    width: 345,
    z: 1,
    durationMs: 8000,
    offsetMs: 2600,
    examples: [
      example(ghost, { kind: "image", src: "/assets/media/zine.png", caption: "Zine" }),
      placeholder(osmosis, "Zine 2"),
      placeholder(spur, "Zine 3"),
    ],
  },
  {
    kind: "site",
    x: -580,
    y: 143,
    width: 330,
    z: 2,
    durationMs: 7500,
    offsetMs: 1300,
    examples: [
      example(tomo, { kind: "image", src: "/assets/media/tomo.png", caption: "Website" }),
      placeholder(eigen, "Site 2"),
      placeholder(metis, "Site 3"),
    ],
  },
  // A rounded polaroid: the photo set into a white card, the label on its chin.
  {
    kind: "polaroid",
    x: -362,
    y: 465,
    width: 330,
    z: 2,
    durationMs: 8500,
    offsetMs: 3900,
    examples: [
      example(flora, { kind: "image", src: "/assets/media/flora.png", caption: "Photo" }),
      placeholder(ghost, "Photo 2"),
      placeholder(tomo, "Photo 3"),
    ],
  },
  // A second video, with its own examples.
  {
    kind: "video",
    x: 18,
    y: 465,
    width: 345,
    z: 1,
    durationMs: 7800,
    offsetMs: 2000,
    examples: [
      example(ghost, { kind: "image", src: "/assets/media/ghost.png", caption: "Launch video" }),
      placeholder(metis, "Video 2"),
      placeholder(tomo, "Video 3"),
    ],
  },
];

// Every company on the site, in directory order. To add one:
//   1. Export its logo from Figma as an SVG and save it as
//      src/assets/logos/<id>.svg (e.g. "acme" -> acme.svg).
//   2. Add a line here with id, name, date (YYYY-MM), and color.
// It then appears in the directory and the intro. Balloon size comes from the
// SVG; anything exported far outside 60-120 wide is rescaled to fit.
//
// Everything else is optional, and worked out when left out:
//   link: the launch post; opened in a new tab when the balloon (not dragged) is
//     clicked, and linked under "Launch" in the open directory row
//   home: top-left of the balloon in the header, on the 1728-wide Figma frame
//   scatter / scatterPhone: which part of the even ring around the logo it takes
//   directoryWidth: width of the logo in the directory row
//   tiles: images for the expanded directory row, used only when the company's
//     media folder is empty. Easier: drop images and videos into
//     src/assets/media/<id>/ and they show up on their own (see the README there).
//     A tile's caption shows under it when it's clicked open; alt is used if it has none.
//   type, founder: shown in the directory row (e.g. "Consumer", "Zain Javaid")
//   blurb: a sentence or two under the images when the row is open
//   backers: listed beside the blurb (e.g. ["a16z", "Audacious", "Abstract"])
//   website: the company's site, linked beside the blurb (e.g. "https://acme.com")
// Until these are filled in, the directory shows placeholder copy (see
// PLACEHOLDER in src/lib/companies.ts).
//
// To use different art in the directory, add src/assets/logos/<id>.directory.svg
// at the size it should appear (about 30 wide).
export type Point = [number, number];

export type Company = {
  id: string;
  name: string;
  date: string; // launch month, "YYYY-MM"
  color: string;
  link?: string;
  home?: Point;
  scatter?: Point;
  scatterPhone?: Point;
  directoryWidth?: number;
  tiles?: { src?: string; alt?: string; caption?: string }[];
  type?: string;
  founder?: string;
  blurb?: string;
  backers?: string[];
  website?: string;
};

export const companies: Company[] = [
  { id: "ghost", name: "Ghost", date: "2026-10", color: "#757575", website: "https://ghost.ai/", directoryWidth: 27.821, link: "https://x.com/zainmfj/status/2107146556176798081", home: [439.09, 0], scatter: [-255, -240], scatterPhone: [-65, -265] },
  { id: "tomo", name: "Tomo", date: "2026-06", color: "#aba800", website: "https://www.tomo.ai/", link: "https://x.com/justoutquan/status/2070175262973862077", home: [514.13, 9.81], scatter: [-120, -175], scatterPhone: [-20, -135] },
  { id: "eigen", name: "Eigen", date: "2026-04", color: "#7ca600", website: "https://teameigen.com/", link: "https://x.com/paulscherer/status/2044812094953164914", home: [1160.1, 7.53], scatter: [95, -230], scatterPhone: [55, -250] },
  { id: "omen", name: "Omen", date: "2026-06", color: "#FF5E00", website: "https://omen.ai/", link: "https://x.com/FounderLaberge/status/2071630096545575317", home: [353.53, 56.92], scatter: [-255, -105], scatterPhone: [-172, -75] },
  { id: "spur", name: "Spur", date: "2025-04", color: "#FF607E", website: "https://www.spurtest.com/", link: "https://www.linkedin.com/posts/anushka-nijhawan-8380361b1_were-excited-to-share-that-spur-has-raised-activity-7318673319002546178-bY3n", home: [344.07, 150.22], scatter: [-390, -195], scatterPhone: [-125, -205] },
  { id: "listen-labs", name: "Listen Labs", date: "2025-04", color: "#0d00ff", website: "https://listenlabs.ai/", link: "https://www.linkedin.com/posts/juengermann_my-first-three-startups-failed-i-learned-activity-7320831755161063424-vxgT", home: [0, 0], scatter: [-85, 225], scatterPhone: [-60, 255] },
  { id: "osmosis", name: "Osmosis", date: "2025-10", color: "#0086C4", website: "https://osmosis.ai/", link: "https://www.linkedin.com/posts/kasey-zhang_were-excited-to-finally-launch-osmosis-activity-7384264333322584085-Su8T", home: [1336.92, 3.24], scatter: [285, -120], scatterPhone: [140, -140] },
  { id: "fulcrum", name: "Fulcrum", date: "2026-01", color: "#9000c0", website: "https://www.withfulcrum.com/", link: "https://www.linkedin.com/feed/update/urn:li:activity:7421952680555728897/", home: [1550.31, 82.53], scatter: [370, 90], scatterPhone: [165, 125] },
  { id: "general-intelligence", name: "General Intelligence", date: "2025-09", color: "#CCA600", website: "https://www.generalintelligencecompany.com/", link: "https://www.x.com/ndrewpignanelli/status/1965452670128587033/" },
  { id: "beacon", name: "Beacon", date: "2026-12", color: "#EA0C00", website: "https://www.beaconholdings.com/", link: "https://x.com/leonardtang_/status/2100618984026730503?a=-_Xy3a7jUq0j0qtZf5g&s=46" },
  { id: "metis", name: "Metis", date: "2026-03", color: "#296d07", website: "https://www.withmetis.ai/", link: "https://www.linkedin.com/posts/aryan-shah1_today-we-are-welcoming-the-metis-team-to-activity-7440073534116331520-80H6", home: [150.98, 91.02], scatter: [-310, 105], scatterPhone: [-110, 125] },
  { id: "flora", name: "Flora", date: "2025-02", color: "#000000", website: "https://flora.ai/", link: "https://x.com/weberwongwong/status/1894794612398792974", home: [247.1, 0.02], scatter: [-425, 20], scatterPhone: [-183, 40] },
  { id: "andera", name: "Andera", date: "2026-07", color: "#540070", website: "https://www.andera.ai/", link: "https://www.linkedin.com/posts/aryo-patel_today-were-announcing-anderas-37m-series-ugcPost-7485003453094850560-yIbF/", home: [1646.36, 7.62], scatter: [150, 215], scatterPhone: [70, 240] },
  { id: "corridor", name: "Corridor", date: "2026-09", color: "#D829F0", website: "https://corridoradvisors.com/", link: "https://www.linkedin.com/feed/update/urn:li:activity:7507831338272743424/", home: [1407.12, 155.36], scatter: [445, -205], scatterPhone: [183, -35] },
  { id: "haize-labs", name: "Haize Labs", date: "2024-06", color: "#2AA2A0", website: "https://haizelabs.com/", link: "https://x.com/haizelabs/status/1800936720990384174", home: [81.12, 4.12], scatter: [-330, 215], scatterPhone: [-165, 205] },
  { id: "coframe", name: "Coframe", date: "2026-11", color: "#000000", website: "https://www.coframe.com/", link: "https://www.linkedin.com/company/coframe-ai/home/", home: [1247.78, 2], scatter: [245, -250], scatterPhone: [150, -245] },
  { id: "general-translation", name: "General Translation", date: "2026-11", color: "#3D75E2", website: "https://generaltranslation.com/en-US", link: "https://x.com/archiemckenzie_/status/2120195855840059638?s=46" },
];

// Widths of the five tiles in an expanded directory row, in design px.
export const tileWidths = [204.595, 114.455, 155.823, 155.823, 188.347];
