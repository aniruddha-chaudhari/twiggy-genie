import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { dishes, restaurants } from './schema.js';

type RawRestaurant = {
  id: string; name: string; city: string; cuisine: string; description: string; lat: number; lng: number;
  rating: number; open_hours: string; is_open: boolean; price_band: number;
};
type RawDish = {
  id: string; restaurant_id: string; name: string; veg_type: 'veg' | 'egg' | 'nonveg'; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
};

const load = async <T>(file: string): Promise<T[]> =>
  JSON.parse(await readFile(new URL(`../../data/${file}`, import.meta.url), 'utf8'));

/** Safe to run again: existing rows are updated in place and ids never change. */
export async function seed(db: Db) {
  const rs = (await load<RawRestaurant>('restaurants.json')).map((r) => ({
    id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description, lat: r.lat, lng: r.lng,
    rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
  }));
  const ds = (await load<RawDish>('dishes.json')).map((d) => ({
    id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level, allergens: d.allergens, price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
  }));

  await db.insert(restaurants).values(rs).onConflictDoUpdate({
    target: restaurants.id,
    set: {
      name: sql`excluded.name`, city: sql`excluded.city`, cuisine: sql`excluded.cuisine`,
      description: sql`excluded.description`, lat: sql`excluded.lat`, lng: sql`excluded.lng`,
      rating: sql`excluded.rating`, openHours: sql`excluded.open_hours`, isOpen: sql`excluded.is_open`,
      priceBand: sql`excluded.price_band`,
    },
  });
  for (let i = 0; i < ds.length; i += 500) {
    await db.insert(dishes).values(ds.slice(i, i + 500)).onConflictDoUpdate({
      target: dishes.id,
      set: {
        restaurantId: sql`excluded.restaurant_id`, name: sql`excluded.name`, vegType: sql`excluded.veg_type`,
        jainFriendly: sql`excluded.jain_friendly`, spiceLevel: sql`excluded.spice_level`,
        allergens: sql`excluded.allergens`, price: sql`excluded.price`, prepMinutes: sql`excluded.prep_minutes`,
        rating: sql`excluded.rating`,
      },
    });
  }
  return { restaurants: rs.length, dishes: ds.length };
}
