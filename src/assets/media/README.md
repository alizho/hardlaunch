# Directory media

Each folder here is one company, named by its `id` in `src/data/content.ts`.
Drop images and videos into a company's folder and they appear in that
company's row in the directory, in the scrolling strip that opens under it.

- **Formats:** images as `.png`, `.jpg`, `.webp`, `.avif` or `.gif`; videos as
  `.mp4` (H.264, works everywhere), `.webm`, `.mov` or `.m4v`. `.mov` and
  `.webm` don't play in every browser, so prefer `.mp4`.
- **Order:** by filename. Prefix them to set it: `01-launch.mp4`, `02-site.png`.
- **Captions:** clicking an image opens it full width with a caption under it,
  taken from the filename without its number: `02-launch-film.mp4` reads
  "Launch film".
- **Videos** play muted on a loop, only while the row is open.
- **Size:** keep videos short and compressed (a few MB each); every file here is
  shipped with the site.
- A company with no files shows gray placeholder tiles. One with fewer than five
  files repeats them to fill the strip.

A new company needs a new folder with the same name as its `id`.
