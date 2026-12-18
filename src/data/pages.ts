// Copy for the blog and about pages. All of it is placeholder for the mockup:
// swap in real posts, people and contact details before these go live.

export type Block = { kind: "p"; text: string } | { kind: "h2"; text: string };

export type Post = {
  slug: string;
  title: string;
  dek: string;
  category: "Essay" | "Case study" | "Playbook" | "News";
  published: string; // the day it went up, as YYYY-MM-DD
  minutes: number;
  author: string;
  body: Block[];
};

const p = (text: string): Block => ({ kind: "p", text });
const h2 = (text: string): Block => ({ kind: "h2", text });

// Placeholder copy, shared by every post for now.
const LOREM: Block[] = [
  p("Placeholder body copy. A launch is the one day a company gets to decide what the world thinks of it first. Most teams spend that day refreshing a dashboard, watching a number climb and hoping it keeps going. We think it should feel more like an opening night: rehearsed, a little nervous, and impossible to miss."),
  p("The best launches we've worked on had one thing in common: a single, specific idea that everything else hung from. The video, the site, the merch and the event were all the same idea, said four different ways. When the idea is right, every piece makes the others stronger. When it's wrong, no amount of polish saves it."),
  p("That sounds obvious, but it's rarely how launches come together. More often there's a deadline, a list of deliverables and a group chat. Each piece gets made on its own, by whoever has time, and the day arrives as a pile of good-enough parts that don't quite add up to anything."),
  h2("Start with the sentence"),
  p("Before anything gets designed we write the one sentence we want a stranger to repeat to a friend. Not a tagline, and not the pitch deck's first slide: the thing someone says over dinner when they're explaining why they signed up. If we can't write it, nobody can film it. If we can, everything after gets faster."),
  p("Getting there usually takes a few days of talking to the founders, reading everything they've written and listening for the moment their voice changes. There's almost always a story they tell differently from the rest, with more energy and fewer qualifiers. That's where the sentence is hiding."),
  p("Once it's written, it becomes the brief for everything. The director reads it before writing a shot list. The designer reads it before opening a file. When two good ideas compete, the one that says the sentence more clearly wins, and nobody has to argue about taste."),
  h2("Make the thing"),
  p("From there it's craft: casting, scripting, building, shipping. We keep the team small and the feedback loops short, so the people making the work are the people in the room when decisions get made. The sentence keeps everyone honest when the schedule gets tight and the ideas get loud."),
  p("We shoot more than we need and cut it down hard. A launch film that runs ninety seconds usually starts as twenty minutes of material, and the difference between a good cut and a great one is almost always what got left out. The same goes for the site: every section has to earn its place."),
  p("Somewhere in the middle there's always a week where it all looks wrong. The edit drags, the site feels empty, the merch samples arrive in the wrong color. That week is normal. It's also when a clear sentence matters most, because it tells you which problems are real and which ones are just nerves."),
  h2("Then make it impossible to ignore"),
  p("On the day itself, everything goes out at once: the film, the site, the post from the founder, the posts from everyone who's been waiting to share it. A launch spread over a week is a whisper; a launch that lands everywhere in the same hour is an event people feel they were part of."),
  p("Placeholder closing paragraph. The launch is a moment, but the work is built to keep earning attention for months after: cut-downs for every channel, behind-the-scenes for the people who want more, and a site that keeps converting long after the first wave of traffic has moved on."),
];

// A post's day, as the list shows it ("Dec 2026") and as the post itself
// does ("December 14, 2026"). Read as a calendar day, whatever the time zone.
const day = (post: Post) => {
  const [y, m, d] = post.published.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const monthOf = (post: Post) =>
  day(post).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
export const dayOf = (post: Post) =>
  day(post).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export const POSTS: Post[] = [
  {
    slug: "launch-videos-are-the-new-landing-page",
    title: "Launch videos are the new landing page",
    dek: "Why the first thing people see about your company is now 90 seconds long, and how to make those seconds count.",
    category: "Essay",
    published: "2026-12-14",
    minutes: 6,
    author: "Hard Launch",
    body: LOREM,
  },
  {
    slug: "behind-the-spur-launch",
    title: "Behind the launch: Spur",
    dek: "A look at how a launch film, a site and a single afternoon of shooting came together.",
    category: "Case study",
    published: "2026-11-19",
    minutes: 8,
    author: "Hard Launch",
    body: LOREM,
  },
  {
    slug: "how-we-write-a-launch-post",
    title: "How we write a launch post",
    dek: "The template we start every announcement from, and the three lines we always cut.",
    category: "Playbook",
    published: "2026-10-08",
    minutes: 4,
    author: "Hard Launch",
    body: LOREM,
  },
  {
    slug: "print-is-back",
    title: "Print is back (it never left)",
    dek: "Why a zine in someone's hand still beats a thread in their feed.",
    category: "Essay",
    published: "2026-09-23",
    minutes: 5,
    author: "Hard Launch",
    body: LOREM,
  },
  {
    slug: "launch-day-checklist",
    title: "The launch day checklist",
    dek: "Everything that has to be true by 9am, in the order we check it.",
    category: "Playbook",
    published: "2026-08-12",
    minutes: 3,
    author: "Hard Launch",
    body: LOREM,
  },
  {
    slug: "booking-q1",
    title: "Now booking launches for Q1",
    dek: "A few spots left for teams launching between January and March.",
    category: "News",
    published: "2026-07-30",
    minutes: 1,
    author: "Hard Launch",
    body: LOREM,
  },
];

// Each category's pill, like the directory's "Backed by" pill: a pale fill
// with deeper, more saturated text in the same hue.
export const CATEGORY_COLORS: Record<Post["category"], { pill: string; ink: string }> = {
  Essay: { pill: "#fff1c2", ink: "#c98700" },
  "Case study": { pill: "#d9f7e4", ink: "#139a52" },
  Playbook: { pill: "#ffe0ef", ink: "#e0368a" },
  News: { pill: "#ece5ff", ink: "#7a4ff0" },
};

// The "All" filter: the directory's own pale blue pill.
export const ALL_COLORS = { pill: "#dff4ff", ink: "#00aeff" };

// The about page: the team, each on a polaroid card. Six of the same person
// for now, as placeholders.
export type Member = { name: string; role: string; photo: string };

export const TEAM: Member[] = Array.from({ length: 6 }, () => ({
  name: "Jacky",
  role: "Founder",
  photo: "/assets/team/jacky.jpg",
}));
