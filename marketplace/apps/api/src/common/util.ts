export function slugify(input: string): string {
  return input
    .toString()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 180) || 'item';
}

export interface Page<T> { items: T[]; total: number; page: number; pageSize: number; pages: number }

export function pageParams(q: { page?: string | number; pageSize?: string | number }, maxSize = 100) {
  const page = Math.max(1, Number(q.page) || 1);
  const pageSize = Math.min(maxSize, Math.max(1, Number(q.pageSize) || 24));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function toPage<T>(items: T[], total: number, page: number, pageSize: number): Page<T> {
  return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export const normaliseCode = (code: string | null | undefined): string => String(code ?? '').toUpperCase().replace(/\s+/g, '');

/** Same customer-facing format as the legacy store (#AUR-000123), so old and new orders look identical. */
export function orderNumber(id: number, _date = new Date()): string {
  return `AUR-${String(id).padStart(6, '0')}`;
}

export const isValidPincode = (pin: string): boolean => /^[1-9]\d{5}$/.test(pin);

/** JSON.stringify that survives BigInt and Prisma.Decimal. */
export function jsonSafe<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}
