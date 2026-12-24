import type { ErrorCode } from '../../src/lib/errors.js';

/** Server codes, plus two the browser adds: no connection, and anything unexpected. */
export type WebErrorCode = ErrorCode | 'NETWORK' | 'INTERNAL';

/** The Record type makes TypeScript complain if a server code has no text here. */
export const ERROR_TEXT: Record<WebErrorCode, string> = {
  ALLERGEN_CONFLICT: 'That dish contains something you are allergic to, so it was not added.',
  DIET_CONFLICT: 'That dish does not fit your diet, so it was not added.',
  UNVERIFIED_ALLERGEN: 'One of your allergies is not covered by the menu data, so no dish can be proven safe. Review it in your profile.',
  RESTAURANT_CLOSED: 'That restaurant is closed right now.',
  WRONG_CITY: 'That restaurant does not deliver in your city.',
  DIFFERENT_RESTAURANT: 'Your cart already has food from another restaurant. An order can come from one restaurant only.',
  PRICE_LIMIT: 'That would take the cart over your price limit, so it was not added.',
  EMPTY_CART: 'Your cart is empty. Add a dish first.',
  INVALID_CONFIRMATION: 'This confirmation is not valid. Nothing was ordered. Ask for a new preview.',
  CONFIRMATION_EXPIRED: 'This preview is more than 10 minutes old. Nothing was ordered. Ask for a new one.',
  CONFIRMATION_USED: 'This preview was already used. Check your order before ordering again.',
  CART_CHANGED: 'Your cart or profile changed after this preview. Nothing was ordered. Ask for a new one.',
  NOT_CANCELLABLE: 'This order can no longer be cancelled. Only an order the kitchen has not started can be.',
  NOT_FOUND: 'We could not find that.',
  UNAUTHORIZED: 'Your session has ended. Log out and log in again.',
  FORBIDDEN: 'You are not allowed to do that.',
  CONFLICT: 'That already exists.',
  RATE_LIMITED: 'Genie is busy right now. Wait a moment, then try again.',
  VALIDATION: 'Something in there is not valid. Check it and try again.',
  NOT_IMPLEMENTED: 'This part is not available yet.',
  NETWORK: 'We could not reach the server. Check your connection and try again.',
  INTERNAL: 'Something went wrong on our side. Try again.',
};

const CODE_PATTERN = new RegExp(`\\b(${Object.keys(ERROR_TEXT).join('|')})\\b`);

/** Finds an error code inside any text: a JSON body, a stream error or an MCP tool error. */
export function findErrorCode(text: string): WebErrorCode {
  return (CODE_PATTERN.exec(text)?.[1] as WebErrorCode | undefined) ?? 'INTERNAL';
}

export class ApiError extends Error {
  constructor(readonly code: WebErrorCode) {
    super(code);
  }
}

export function errorCode(error: unknown): WebErrorCode {
  if (error instanceof ApiError) return error.code;
  if (error instanceof TypeError) return 'NETWORK'; // what fetch throws when offline
  return findErrorCode(String(error));
}
