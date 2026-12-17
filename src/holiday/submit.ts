export const SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export type Size = (typeof SIZES)[number];

export type Claim = {
  name: string;
  email: string;
  phone: string;
  address: string;
  size: Size;
};

// Where claims go is not decided yet. Set VITE_HOLIDAY_ENDPOINT to any URL that
// accepts a JSON POST (a Vercel function, Formspree, a Sheets webhook) and the
// form starts sending there. Without it, claims only go to the console.
const ENDPOINT = import.meta.env.VITE_HOLIDAY_ENDPOINT as string | undefined;

export async function submitClaim(claim: Claim): Promise<void> {
  if (!ENDPOINT) {
    console.info("[holiday] no VITE_HOLIDAY_ENDPOINT set, claim not sent:", claim);
    await new Promise((resolve) => setTimeout(resolve, 700));
    return;
  }

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ ...claim, submittedAt: new Date().toISOString() }),
  });
  if (!response.ok) throw new Error(`Claim failed with ${response.status}`);
}
