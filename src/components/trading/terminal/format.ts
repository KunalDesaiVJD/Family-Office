export const price = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const signed = (v: number) => `${v > 0 ? "+" : ""}${price(v)}`;

export const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

export const tone = (v: number) => (v > 0 ? "text-emerald-600" : v < 0 ? "text-red-500" : "text-muted");

export const rupees = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
