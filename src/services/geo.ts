import { avg, eq } from 'drizzle-orm';
import { TRAVEL_SPEED_KMH, type City } from '../contract.js';
import type { Db } from '../db/client.js';
import { restaurants } from '../db/schema.js';

export type Point = { lat: number; lng: number };
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Haversine: straight-line distance over the surface of the Earth. */
export function distanceKm(a: Point, b: Point) {
  const h = Math.sin(radians(b.lat - a.lat) / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export const etaMinutes = (prepMinutes: number, km: number) =>
  Math.ceil(prepMinutes + (km / TRAVEL_SPEED_KMH) * 60);

/** Default location for a user who gave only a city: the average of its restaurants. */
export async function cityCentre(db: Db, city: City): Promise<Point> {
  const [row] = await db.select({ lat: avg(restaurants.lat), lng: avg(restaurants.lng) })
    .from(restaurants).where(eq(restaurants.city, city));
  return { lat: Number(row!.lat), lng: Number(row!.lng) };
}
