import type { CommerceService } from '../contract.js';
import type { Db } from '../db/client.js';
import { AppError } from '../lib/errors.js';

/** T0 stub. Ticket T1 replaces the body with the real service. */
export function createCommerce(_db: Db): CommerceService {
  const todo = async (): Promise<never> => {
    throw new AppError('NOT_IMPLEMENTED', 'Commerce service is not built yet');
  };
  return {
    searchRestaurants: todo, getMenu: todo, addToCart: todo, viewCart: todo, previewOrder: todo,
    placeOrder: todo, trackOrder: todo, cancelOrder: todo, listOrders: todo,
  };
}
