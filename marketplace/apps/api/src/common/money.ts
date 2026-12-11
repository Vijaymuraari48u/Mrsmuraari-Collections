import { Prisma } from '@prisma/client';

export type Dec = Prisma.Decimal;
export const D = (v: Prisma.Decimal.Value | null | undefined): Prisma.Decimal => new Prisma.Decimal(v ?? 0);

/** Round half-up to 2 decimals, matching PHP round($x, 2) for positive values. */
export const round2 = (v: Prisma.Decimal.Value): Prisma.Decimal =>
  D(v).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export const max0 = (v: Prisma.Decimal): Prisma.Decimal => (v.isNegative() ? D(0) : v);
export const minDec = (a: Prisma.Decimal, b: Prisma.Decimal): Prisma.Decimal => (a.lessThan(b) ? a : b);
export const toNum = (v: Prisma.Decimal.Value | null | undefined): number => D(v).toNumber();
export const toPaise = (v: Prisma.Decimal.Value): number => round2(v).mul(100).toNumber();
