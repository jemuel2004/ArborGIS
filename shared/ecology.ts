/** Ecological calculations. Server-side aggregates use the equivalent SQL function `agb_kg`. */
import { DEFAULT_WOOD_DENSITY } from './constants.js';

/** IPCC (2006) default carbon fraction of dry biomass for tropical forests. */
export const CARBON_FRACTION = 0.47;
/** Molecular weight ratio of CO₂ to C (44/12). */
export const CO2_PER_CARBON = 44 / 12;

export type BiomassMethod = 'chave2014' | 'brown1997';

export const BIOMASS_METHODS: Record<BiomassMethod, { label: string; formula: string; reference: string }> = {
  chave2014: {
    label: 'Pantropical model with height',
    formula: 'AGB = 0.0673 × (ρ · D² · H)^0.976',
    reference: 'Chave et al. (2014), Global Change Biology 20: 3177–3190',
  },
  brown1997: {
    label: 'Moist tropical forest model (no height)',
    formula: 'AGB = exp(−2.134 + 2.530 · ln D)',
    reference: 'Brown (1997), FAO Forestry Paper 134',
  },
};

/** Above-ground biomass (kg) from DBH (cm), height (m) and wood density (g/cm³). */
export function abovegroundBiomassKg(
  dbhCm: number,
  heightM: number | null | undefined,
  woodDensity: number | null | undefined,
): { agbKg: number; method: BiomassMethod } {
  if (heightM != null && heightM > 0) {
    const rho = woodDensity ?? DEFAULT_WOOD_DENSITY;
    return { agbKg: 0.0673 * Math.pow(rho * dbhCm * dbhCm * heightM, 0.976), method: 'chave2014' };
  }
  return { agbKg: Math.exp(-2.134 + 2.53 * Math.log(dbhCm)), method: 'brown1997' };
}

export interface DiversityIndices {
  /** Number of species (S). */
  richness: number;
  /** Number of individuals (N). */
  individuals: number;
  /** Shannon–Wiener index H′ (natural log). */
  shannon: number;
  /** Gini–Simpson index 1 − Σp². */
  simpson: number;
  /** Pielou's evenness J′ = H′ / ln S (null when S < 2). */
  evenness: number | null;
}

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

export function diversityIndices(counts: number[]): DiversityIndices {
  const xs = counts.filter((c) => c > 0);
  const n = xs.reduce((a, b) => a + b, 0);
  if (n === 0) return { richness: 0, individuals: 0, shannon: 0, simpson: 0, evenness: null };
  let h = 0;
  let d = 0;
  for (const c of xs) {
    const p = c / n;
    h -= p * Math.log(p);
    d += p * p;
  }
  const s = xs.length;
  return {
    richness: s,
    individuals: n,
    shannon: round(h),
    simpson: round(1 - d),
    evenness: s > 1 ? round(h / Math.log(s)) : null,
  };
}

/** Survival rate (0–1) or null when nothing was planted. */
export const survivalRate = (alive: number, planted: number): number | null =>
  planted > 0 ? Math.min(1, alive / planted) : null;
