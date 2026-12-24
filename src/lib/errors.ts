/** Every business failure uses one of these codes, in both REST and MCP. */
export const ERROR_CODES = [
  'ALLERGEN_CONFLICT', 'DIET_CONFLICT', 'UNVERIFIED_ALLERGEN',
  'RESTAURANT_CLOSED', 'WRONG_CITY', 'DIFFERENT_RESTAURANT', 'PRICE_LIMIT', 'EMPTY_CART',
  'INVALID_CONFIRMATION', 'CONFIRMATION_EXPIRED', 'CONFIRMATION_USED', 'CART_CHANGED',
  'NOT_CANCELLABLE', 'NOT_FOUND', 'UNAUTHORIZED', 'FORBIDDEN', 'CONFLICT',
  'RATE_LIMITED', 'VALIDATION', 'NOT_IMPLEMENTED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

const HTTP_STATUS: Partial<Record<ErrorCode, 400 | 401 | 403 | 404 | 429 | 501>> = {
  VALIDATION: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, RATE_LIMITED: 429, NOT_IMPLEMENTED: 501,
};

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'AppError';
  }

  /** Rule conflicts (allergen, closed restaurant, used id...) are 409. */
  get status() {
    return HTTP_STATUS[this.code] ?? 409;
  }
}
