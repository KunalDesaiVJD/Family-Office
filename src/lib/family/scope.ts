// What the Family Members list has selected: the whole family, one member or
// one Angel account. Kept in the URL as ?v=m:<id> or ?v=a:<id>.

export type Scope = { kind: "family" } | { kind: "member"; id: string } | { kind: "account"; id: string };

export function scopeParam(s: Scope): string {
  return s.kind === "family" ? "" : `${s.kind === "member" ? "m" : "a"}:${s.id}`;
}

export function parseScope(v: string | undefined, members: { id: string; accounts: { id: string }[] }[]): Scope {
  const [k, id] = (v ?? "").split(":");
  if (k === "m" && members.some((m) => m.id === id)) return { kind: "member", id };
  if (k === "a" && members.some((m) => m.accounts.some((a) => a.id === id))) return { kind: "account", id };
  return { kind: "family" };
}
