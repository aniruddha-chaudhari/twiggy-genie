import type { CommerceService } from '../contract.js';
import type { Db } from '../db/client.js';
import { addToCart, viewCart } from './cart.js';
import { getMenu, searchRestaurants } from './catalog.js';
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from './orders.js';

export { normaliseAllergens } from './allergens.js';
export { cityCentre } from './geo.js';

/** `now` is a parameter so tests can move the clock instead of waiting. */
export function createCommerce(db: Db, now: () => Date = () => new Date()): CommerceService {
  return {
    searchRestaurants: (userId, input) => searchRestaurants(db, userId, input),
    getMenu: (userId, input) => getMenu(db, userId, input),
    addToCart: (userId, input) => addToCart(db, userId, input, now),
    viewCart: (userId) => viewCart(db, userId),
    previewOrder: (userId) => previewOrder(db, userId, now),
    placeOrder: (userId, input) => placeOrder(db, userId, input, now),
    trackOrder: (userId, input) => trackOrder(db, userId, input, now),
    cancelOrder: (userId, input) => cancelOrder(db, userId, input, now),
    listOrders: (userId, limit = 10) => listOrders(db, userId, limit, now),
  };
}
