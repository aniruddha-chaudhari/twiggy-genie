import type { City, Diet, Profile } from '../contract.js';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { cityCentre } from '../services/geo.js';
import { normaliseAllergens } from '../services/allergens.js';

export type NewUser = {
  kind: Profile['kind'];
  name: string;
  diet: Diet;
  allergens: string[];
  budget: number | null;
  city: City;
  address: string;
  email?: string;
  passwordHash?: string;
};

/** Every account is created here. Returns undefined if the email is already taken. */
export async function createUser(db: Db, { allergens, ...input }: NewUser) {
  const known = normaliseAllergens(allergens);
  const [user] = await db.insert(users).values({
    ...input,
    allergens: known.allergens,
    unverifiedAllergens: known.unverified,
    ...(await cityCentre(db, input.city)),
  }).onConflictDoNothing({ target: users.email }).returning();
  return user;
}

/** Picks fields one by one, so the password hash can never be returned by accident. */
export const toProfile = (u: typeof users.$inferSelect): Profile => ({
  id: u.id, email: u.email, name: u.name, kind: u.kind, diet: u.diet, allergens: u.allergens,
  unverified_allergens: u.unverifiedAllergens, budget: u.budget, city: u.city as City, address: u.address,
  lat: u.lat, lng: u.lng,
});
