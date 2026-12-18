export const SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export type Size = (typeof SIZES)[number];

export type Claim = {
  name: string;
  email: string;
  phone: string;
  address: string;
  size: Size;
};

// Claims go to a Google Sheet through the Apps Script in scripts/holiday-sheet.gs.
// Set VITE_HOLIDAY_ENDPOINT to its web app URL (…/exec). Without it, claims
// only go to the console.
const ENDPOINT = import.meta.env.VITE_HOLIDAY_ENDPOINT as string | undefined;

export async function submitClaim(claim: Claim): Promise<void> {
  if (!ENDPOINT) {
    console.info("[holiday] no VITE_HOLIDAY_ENDPOINT set, claim not sent:", claim);
    await new Promise((resolve) => setTimeout(resolve, 700));
    return;
  }

  // Sent as plain text, so the browser makes a simple request: Apps Script
  // can't answer the CORS preflight that a JSON content type would need.
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...claim, submittedAt: new Date().toISOString() }),
  });
  if (!response.ok) throw new Error(`Claim failed with ${response.status}`);
  // Apps Script answers 200 even when it turns a claim down: read its reply.
  const reply = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (reply && reply.ok === false) throw new Error(`Claim refused: ${reply.error ?? "unknown"}`);
}
