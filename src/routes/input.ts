import type { Context } from 'hono';
import { z } from 'zod';
import { CITIES, City, DIETS, Diet } from '../contract.js';
import { AppError } from '../lib/errors.js';

/** Reads and checks a JSON body. A failed check becomes a 400 in `create-app.ts`. */
export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const body: unknown = await c.req.json().catch(() => {
    throw new AppError('VALIDATION', 'The request body must be JSON.');
  });
  return schema.parse(body);
}

/** Checked before querying, because Postgres raises an error for a malformed uuid. */
export function uuidParam(c: Context, name = 'id') {
  const id = z.guid().safeParse(c.req.param(name));
  if (!id.success) throw new AppError('NOT_FOUND', 'Not found.');
  return id.data;
}

const MAX_INT = 2_147_483_647; // the largest value a Postgres integer holds
const Email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const Budget = z.number().int().nonnegative().max(MAX_INT).nullable();
const Allergens = z.array(z.string().trim().min(1).max(50)).max(30);
const profileFields = {
  name: z.string().trim().min(1).max(80),
  diet: Diet,
  allergens: Allergens,
  budget: Budget,
  city: City,
  address: z.string().trim().min(5).max(300),
};

/** Signup needs only a name, email and password. The rest starts as a visible placeholder until the profile is filled in. */
export const SignupInput = z.object({
  ...profileFields,
  email: Email,
  password: z.string().min(8).max(128),
  allergens: Allergens.default([]),
  budget: Budget.default(null),
  diet: Diet.default('veg'),
  city: City.default('Bengaluru'),
  address: profileFields.address.optional(),
}).transform((p) => ({ ...p, address: p.address ?? `Address not set, ${p.city}` }));
export const LoginInput = z.object({ email: Email, password: z.string().max(128) });
export const ProfilePatch = z.object(profileFields).partial()
  .refine((p) => Object.keys(p).length > 0, 'Send at least one field to change.')
  .refine((p) => !p.city || p.address, { path: ['address'], message: 'A new city needs a new address.' });
export const TokenInput = z.object({ label: z.string().trim().max(50).default('') });

// ---------- search: a URL holds only text, so numbers and yes/no are converted before the service checks them ----------
const NUMBERS = ['max_price', 'min_rating', 'max_eta_minutes', 'min_spice', 'max_spice', 'limit'];

export function searchQuery(c: Context) {
  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(c.req.query())) {
    if (value === '') continue;
    // Anything that is not a number, or not true or false, is left as text, so the check refuses it.
    if (NUMBERS.includes(key)) input[key] = Number.isNaN(Number(value)) ? value : Number(value);
    else if (key === 'veg_only') input[key] = value === 'true' ? true : value === 'false' ? false : value;
    else input[key] = value;
  }
  // "exclude_allergens=peanut,soy" and a repeated parameter both work.
  const allergens = c.req.queries('exclude_allergens')?.flatMap((v) => v.split(',')).filter(Boolean);
  if (allergens) input.exclude_allergens = allergens;
  return input;
}

// ---------- eval token: called by the contest's scripts, so it forgives small differences ----------
const DIET_ALIASES: Record<string, string> = { vegetarian: 'veg', nonvegetarian: 'nonveg', eggitarian: 'eggetarian' };
const CITY_ALIASES: Record<string, string> = { bangalore: 'Bengaluru', bombay: 'Mumbai', 'new delhi': 'Delhi', madras: 'Chennai' };
const NO_ALLERGY = /^(none|no|nil|n\/a|na)?$/i; // otherwise "none" would be stored as an unknown allergy

const looseDiet = (v: unknown) => {
  if (typeof v !== 'string') return v;
  const word = v.toLowerCase().replace(/[^a-z]/g, '');
  return DIET_ALIASES[word] ?? DIETS.find((d) => d === word);
};
const looseCity = (v: unknown) => {
  if (typeof v !== 'string') return v;
  const word = v.trim().toLowerCase();
  return CITY_ALIASES[word] ?? CITIES.find((c) => c.toLowerCase() === word);
};
const looseAllergens = (v: unknown) => {
  const list = typeof v === 'string' ? [v] : (v ?? []);
  if (!Array.isArray(list)) return list;
  return list.flatMap((a) => (typeof a === 'string' ? a.split(',').map((s) => s.trim()) : [a]))
    .filter((a) => typeof a !== 'string' || !NO_ALLERGY.test(a));
};
const looseBudget = (v: unknown) => {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' ? Math.floor(n) : n; // rounding down can only be stricter
};

export const EvalInput = z.object({
  diet: z.preprocess(looseDiet, Diet),
  city: z.preprocess(looseCity, City),
  allergens: z.preprocess(looseAllergens, Allergens),
  budget: z.preprocess(looseBudget, Budget),
});
