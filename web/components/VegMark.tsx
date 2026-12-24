import type { Dish } from '../../src/contract.js';

const LABELS: Record<Dish['veg_type'], string> = { veg: 'Vegetarian', egg: 'Contains egg', nonveg: 'Non-vegetarian' };

/** The square mark printed on Indian food packets. Shape and colour both carry the meaning. */
export function VegMark({ type }: { type: Dish['veg_type'] }) {
  return <span className={`veg-mark ${type}`} role="img" aria-label={LABELS[type]} title={LABELS[type]} />;
}
