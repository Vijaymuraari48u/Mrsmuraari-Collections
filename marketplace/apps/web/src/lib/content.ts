import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { api } from './server-api';

export type Settings = Record<string, string | null>;
export async function publicSettings(): Promise<Settings> { return api<Settings>('content/settings', { revalidate: 300 }).catch(() => ({})); }
export function json<T>(v: string | null | undefined, fallback: T): T { if (!v) return fallback; try { return JSON.parse(v) as T; } catch { return fallback; } }
export async function bundled(name: string): Promise<string> { return readFile(path.join(process.cwd(), 'src', 'content', name), 'utf8').catch(() => ''); }
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
