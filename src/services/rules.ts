import { ALLERGENS } from '../contract.js';

// Small local version for T2. Ticket T1 owns this file: keep T1's version when merging.
const SYNONYMS: Record<string, string[]> = {
  milk: ['dairy'], lactose: ['dairy'], cheese: ['dairy'], paneer: ['dairy'], butter: ['dairy'], ghee: ['dairy'], curd: ['dairy'],
  wheat: ['gluten'], soya: ['soy'], groundnut: ['peanut'], nut: ['peanut', 'tree_nut'],
  almond: ['tree_nut'], cashew: ['tree_nut'], walnut: ['tree_nut'], pistachio: ['tree_nut'],
  prawn: ['shellfish'], shrimp: ['shellfish'], crab: ['shellfish'], lobster: ['shellfish'], seafood: ['shellfish', 'fish'],
};

/** Splits allergies into labels the dataset knows and ones it does not. */
export function normalizeAllergens(input: string[]): { allergens: string[]; unverified: string[] } {
  const allergens = new Set<string>();
  const unverified = new Set<string>();
  for (const raw of input) {
    const word = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!word) continue;
    const names = [word, word.replace(/s$/, '')];
    const known = names.find((n) => (ALLERGENS as readonly string[]).includes(n));
    const mapped = known ? [known] : names.map((n) => SYNONYMS[n]).find(Boolean);
    if (mapped) mapped.forEach((a) => allergens.add(a));
    else unverified.add(word);
  }
  return { allergens: [...allergens], unverified: [...unverified] };
}
