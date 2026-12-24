import { avg, eq } from 'drizzle-orm';
import type { City } from '../contract.js';
import type { Db } from '../db/client.js';
import { restaurants } from '../db/schema.js';

// Small local version for T2. Ticket T1 owns this file: keep T1's version when merging.
/** The average position of the city's restaurants, used as the default delivery location. */
export async function cityCentre(db: Db, city: City): Promise<{ lat: number; lng: number }> {
  const [row] = await db.select({ lat: avg(restaurants.lat).mapWith(Number), lng: avg(restaurants.lng).mapWith(Number) })
    .from(restaurants).where(eq(restaurants.city, city));
  if (row?.lat == null || row.lng == null) throw new Error(`No restaurants in ${city}. Has the database been seeded?`);
  return { lat: row.lat, lng: row.lng };
}
