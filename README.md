# Hard Launch

The Hard Launch site. React 19 + Vite.

```sh
npm install
npm run dev
```

## Holiday page

`holiday.hardlaunch.company` serves a one-page merch claim form behind a wrapped
present (pull the bow to open it). Locally it is at http://localhost:5173/holiday.

- Code: `src/holiday/`. Assets from brand.hardlaunch.company: `public/holiday/`.
- The page shows on any host that starts with `holiday.`, and on `/holiday`.
  Point the `holiday` subdomain at the same deployment as the main site.
- Claims go to `VITE_HOLIDAY_ENDPOINT` as a JSON POST
  (`{ name, address, size, submittedAt }`). Without it, a claim only goes to the
  browser console. Nothing is stored yet.
