import { query } from '../db/pool.js';

/**
 * speciesId → trait → values for the public identification key (published species only).
 * Cached in memory because the key is evaluated on every answer change; invalidated when species change.
 */
export type TraitIndex = Map<number, Map<string, Set<string>>>;

const TTL_MS = 5 * 60 * 1000;
let cache: { at: number; index: Promise<TraitIndex> } | null = null;

async function build(): Promise<TraitIndex> {
  const rows = await query<{ id: number; trait: string | null; value: string | null }>(
    `SELECT s.id, t.trait, t.value FROM species s LEFT JOIN species_traits t ON t.species_id = s.id
      WHERE s.status = 'published'`,
  );
  const index: TraitIndex = new Map();
  for (const r of rows) {
    let traits = index.get(r.id);
    if (!traits) {
      traits = new Map();
      index.set(r.id, traits);
    }
    if (r.trait && r.value) {
      let values = traits.get(r.trait);
      if (!values) {
        values = new Set();
        traits.set(r.trait, values);
      }
      values.add(r.value);
    }
  }
  return index;
}

export function getTraitIndex(): Promise<TraitIndex> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const index = build();
    cache = { at: Date.now(), index };
    index.catch(() => {
      cache = null;
    });
  }
  return cache.index;
}

export function invalidateTraitIndex(): void {
  cache = null;
}
