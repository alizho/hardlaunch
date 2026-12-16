# Hard Launch

The Hard Launch site. React 19 + Vite.

```sh
npm install
npm run dev
```

## Holiday page

`holiday.hardlaunch.company` serves a one-page merch claim form behind a wrapped
3D present. Grab a ribbon end and pull to untie the bow and open it.
Locally it is at http://localhost:5173/holiday.

- Code: `src/holiday/`. Assets from brand.hardlaunch.company: `public/holiday/`.
- The present is three.js with cannon-es physics: `src/holiday/gift/`.
  `GiftScene.ts` holds the scene and the unwrap timeline; `ribbon.ts` is the
  Verlet ribbon. Without WebGL the page opens directly.
- The page shows on any host that starts with `holiday.`, and on `/holiday`.
  Point the `holiday` subdomain at the same deployment as the main site.
- Claims go to `VITE_HOLIDAY_ENDPOINT` as a JSON POST
  (`{ name, address, size, submittedAt }`). Without it, a claim only goes to the
  browser console. Nothing is stored yet.
