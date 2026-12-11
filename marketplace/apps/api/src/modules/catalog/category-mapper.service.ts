import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';

/** How a source category was matched to one of our categories. */
export type MatchKind = 'mapping' | 'exact' | 'parent' | 'similar' | 'none';
export interface CategoryMatch { categoryId: number | null; kind: MatchKind; note?: string }
interface Cat { id: number; name: string; slug: string; parentId: number | null; norm: string; tokens: Set<string> }

/** Lower-case, plain words; "Silk  Sarees!" -> "silk sarees". */
export const normCategory = (s: string): string => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
const singular = (w: string) => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && /(ses|xes|shes|ches)$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const STOP = new Set(['and', 'for', 'the', 'of', 'with', 'collection', 'collections', 'online', 'new']);
const tokens = (s: string) => new Set(normCategory(s).split(' ').filter((w) => w && !STOP.has(w)).map(singular));
const jaccard = (a: Set<string>, b: Set<string>) => { if (!a.size || !b.size) return 0; let i = 0; a.forEach((x) => { if (b.has(x)) i++; }); return i / (a.size + b.size - i); };

/** "Women > Silk Sarees" or ("Women", "Silk Sarees") -> normalised key "women > silk sarees". */
export function categoryKey(main?: string | null, sub?: string | null): { key: string; label: string; parts: string[] } {
  const parts = [main, sub].flatMap((p) => String(p ?? '').split(/\s*(?:>|\/|»|\|)\s*/)).map((p) => p.trim()).filter(Boolean);
  return { key: parts.map(normCategory).join(' > ').slice(0, 190), label: parts.join(' > '), parts };
}

/**
 * Maps supplier / spreadsheet categories onto OUR category tree.
 * It only ever reads categories: an unknown category is reported, never created,
 * so our main category structure cannot be replaced by a supplier's.
 */
@Injectable()
export class CategoryMapperService {
  constructor(private readonly prisma: PrismaService) {}

  /** Loads categories and saved mappings once; reuse the returned matcher for a whole import. */
  async matcher(source = 'any') {
    const src = normCategory(source).replace(/ /g, '-') || 'any';
    const [rows, maps] = await Promise.all([
      this.prisma.category.findMany({ select: { id: true, name: true, slug: true, parentId: true } }),
      this.prisma.categoryMapping.findMany({ where: { source: { in: Array.from(new Set(['any', src])) } } }),
    ]);
    const cats: Cat[] = rows.map((c) => ({ ...c, norm: normCategory(c.name), tokens: tokens(`${c.name} ${c.slug.replace(/-/g, ' ')}`) }));
    const byId = new Map(cats.map((c) => [c.id, c]));
    const mapping = new Map<string, number>();
    maps.filter((m) => m.source === 'any').forEach((m) => mapping.set(m.externalKey, m.categoryId));
    maps.filter((m) => m.source !== 'any').forEach((m) => mapping.set(m.externalKey, m.categoryId)); // supplier-specific wins
    const exact = (part: string, parentId?: number | null): Cat[] => {
      const n = normCategory(part); const sl = n.replace(/ /g, '-');
      return cats.filter((c) => (c.norm === n || c.slug === sl || singular(c.norm) === singular(n)) && (parentId === undefined || c.parentId === parentId));
    };
    const similar = (part: string, within?: Cat[]): { cat: Cat; score: number } | null => {
      const t = tokens(part); const pool = within ?? cats;
      const scored = pool.map((c) => ({ cat: c, score: jaccard(t, c.tokens) })).filter((x) => x.score >= 0.5).sort((a, b) => b.score - a.score);
      if (!scored.length) return null;
      if (scored.length > 1 && scored[1].score === scored[0].score) return null; // ambiguous: let a person decide
      return scored[0];
    };
    const pathName = (c: Cat) => (c.parentId && byId.get(c.parentId) ? `${byId.get(c.parentId)!.name} > ${c.name}` : c.name);

    const match = (main?: string | null, sub?: string | null): CategoryMatch & { key: string; label: string } => {
      const { key, label, parts } = categoryKey(main, sub);
      if (!parts.length) return { key, label, categoryId: null, kind: 'none', note: 'No category given' };
      const saved = mapping.get(key);
      if (saved && byId.has(saved)) return { key, label, categoryId: saved, kind: 'mapping' };
      // Walk the path from the top: "Women > Sarees > Silk" -> deepest category we can place exactly.
      let current: Cat | null = null; let unmatched: string | null = null;
      for (const part of parts) {
        const hit: Cat[] = current ? exact(part, current.id) : exact(part);
        const pick: Cat | null | undefined = hit.length === 1 ? hit[0] : current ? null : hit.find((h) => h.parentId === null) ?? null;
        if (pick) { current = pick; continue; }
        // A deeper part may still name one of our categories directly (supplier trees differ from ours).
        const anywhere = exact(part);
        if (anywhere.length === 1) { current = anywhere[0]; continue; }
        unmatched = part; break;
      }
      if (current && !unmatched) return { key, label, categoryId: current.id, kind: 'exact' };
      const last = parts[parts.length - 1];
      const near = similar(last, current ? cats.filter((c) => c.parentId === current!.id) : undefined) ?? (current ? null : similar(parts.join(' ')));
      if (near) return { key, label, categoryId: near.cat.id, kind: 'similar', note: `"${label}" looks like ${pathName(near.cat)}` };
      if (current) return { key, label, categoryId: current.id, kind: 'parent', note: `"${unmatched}" is not one of our categories; placed in ${pathName(current)}` };
      return { key, label, categoryId: null, kind: 'none', note: `"${label}" does not match any of our categories` };
    };
    return { match, pathName: (id: number) => (byId.get(id) ? pathName(byId.get(id)!) : null), source: src, exists: (id: number) => byId.has(id) };
  }

  /** Remember a decision so later imports from this source map automatically. */
  async remember(source: string, label: string, key: string, categoryId: number, actorId?: number) {
    const src = normCategory(source).replace(/ /g, '-') || 'any';
    await this.prisma.categoryMapping.upsert({
      where: { source_externalKey: { source: src, externalKey: key } },
      create: { source: src, externalKey: key, externalName: label.slice(0, 255), categoryId, createdById: actorId ?? null },
      update: { categoryId, externalName: label.slice(0, 255) },
    });
  }
}
