import { ALLERGENS } from '../contract.js';

type Allergen = (typeof ALLERGENS)[number];

/** What people say, mapped to the labels the dataset uses. Words are singular, see `singular` below. */
const SYNONYMS: Record<Allergen, string[]> = {
  dairy: ['dairy', 'milk', 'lactose', 'cheese', 'paneer', 'butter', 'ghee', 'curd', 'yogurt', 'yoghurt', 'cream', 'whey', 'casein'],
  gluten: ['gluten', 'wheat', 'maida', 'atta', 'rava', 'suji', 'semolina', 'barley', 'rye'],
  soy: ['soy', 'soya', 'soybean', 'soya bean', 'soy sauce', 'tofu'],
  peanut: ['peanut', 'groundnut', 'moongphali', 'mungfali', 'nut'],
  tree_nut: ['tree nut', 'treenut', 'almond', 'badam', 'cashew', 'cashew nut', 'kaju', 'walnut', 'akhrot', 'pistachio', 'pista', 'hazelnut', 'pecan', 'brazil nut', 'macadamia', 'nut'],
  egg: ['egg', 'anda'],
  shellfish: ['shellfish', 'prawn', 'shrimp', 'crab', 'lobster', 'crustacean', 'oyster', 'clam', 'mussel', 'squid', 'seafood'],
  fish: ['fish', 'salmon', 'tuna', 'seafood'],
};

const NOTHING = ['', 'none', 'nil', 'na', 'n a', 'nothing'];
const singular = (word: string) => (word.length > 3 && !word.endsWith('ss') ? word.replace(/s$/, '') : word);

/**
 * Turns free text into dataset labels. Anything we have no label for goes to `unverified`,
 * and the rules then block every dish, because we cannot promise that any of them is safe.
 */
export function normaliseAllergens(input: readonly string[]) {
  const allergens = new Set<Allergen>();
  const unverified = new Set<string>();
  for (const part of input.flatMap((text) => text.toLowerCase().split(/,|;|\/|&|\band\b/))) {
    const word = part
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
      .replace(/\b(allergy|allergies|allergic|allergen|intolerance|intolerant|free|products?|no)\b/g, '')
      .trim().split(/\s+/).map(singular).join(' ');
    if (NOTHING.includes(word)) continue;
    const matches = ALLERGENS.filter((a) => SYNONYMS[a].includes(word));
    if (matches.length) matches.forEach((a) => allergens.add(a));
    else unverified.add(word);
  }
  // Sorted, so the same rules always produce the same confirmation hash.
  return { allergens: [...allergens].sort(), unverified: [...unverified].sort() };
}
