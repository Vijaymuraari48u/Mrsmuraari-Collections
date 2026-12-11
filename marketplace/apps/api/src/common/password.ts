import * as bcrypt from 'bcryptjs';

/**
 * Verifies passwords hashed by PHP password_hash() (bcrypt "$2y$") as well as
 * hashes created by this platform ("$2b$"). $2y$ and $2b$ are the same algorithm;
 * only the prefix differs, so existing customers keep their passwords.
 */
export async function verifyPassword(plain: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash || !plain) return false;
  const normalised = hash.startsWith('$2y$') ? `$2b$${hash.slice(4)}` : hash;
  if (!/^\$2[aby]\$\d{2}\$/.test(normalised)) return false;
  return bcrypt.compare(plain, normalised);
}

export const hashPassword = (plain: string): Promise<string> => bcrypt.hash(plain, 12);

export function passwordPolicyError(plain: string): string | null {
  if (typeof plain !== 'string' || plain.length < 8) return 'Password must be at least 8 characters.';
  if (plain.length > 128) return 'Password is too long.';
  return null;
}
