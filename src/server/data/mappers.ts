import "server-only";

import type { Prisma } from "@prisma/client";

/** Prisma enum (SCREAMING_CASE) to the UI's snake_case union. */
export function lower<T extends string>(value: string): T {
  return value.toLowerCase() as T;
}

export function num(value: Prisma.Decimal | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === "number" ? value : value.toNumber();
}

export function numOrNull(value: Prisma.Decimal | null | undefined): number | null {
  return value === null || value === undefined ? null : value.toNumber();
}

export function iso(value: Date | null | undefined): string {
  return value ? value.toISOString() : "";
}

export function day(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : "";
}
