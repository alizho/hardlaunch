// The client logos, the same ones that float on the main site. The ribbon is
// printed with them, and they float in the snow globe. The ".directory"
// variants are flat versions for the list.
export const LOGOS = Object.entries(
  import.meta.glob<string>("../assets/logos/*.svg", { query: "?url", import: "default", eager: true }),
)
  .filter(([path]) => !path.endsWith(".directory.svg"))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);
