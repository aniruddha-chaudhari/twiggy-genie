import type { z } from 'zod';
import type { Cart, City, Diet, Order, PlaceOutput, Profile } from '../../src/contract.js';
import { ApiError, findErrorCode } from './errors.js';

export type PlaceResult = z.infer<typeof PlaceOutput>;
export type ProfileChanges = {
  name: string; address: string; city: City; diet: Diet; allergens: string[]; budget: number | null;
};
export type Token = { id: string; label: string; created_at: string; expires_at: string };

/** One place for fetch: sends JSON, and turns every failure into an ApiError. */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK');
  }
  const text = await response.text();
  if (!response.ok) throw new ApiError(findErrorCode(text));
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  signUp: (input: { name: string; email: string; password: string }) => request('POST', '/auth/signup', input),
  logIn: (input: { email: string; password: string }) => request('POST', '/auth/login', input),
  tryDemo: () => request('POST', '/auth/demo', {}),
  logOut: () => request('POST', '/auth/logout', {}),

  me: async () => (await request<{ profile: Profile }>('GET', '/me')).profile,
  updateMe: async (changes: ProfileChanges) => (await request<{ profile: Profile }>('PATCH', '/me', changes)).profile,

  tokens: async () => (await request<{ tokens: Token[] }>('GET', '/tokens')).tokens,
  createToken: (label: string) => request<{ token: string }>('POST', '/tokens', { label }),
  revokeToken: (id: string) => request('DELETE', `/tokens/${id}`),

  cart: async () => (await request<{ cart: Cart }>('GET', '/cart')).cart,
  orders: async () => (await request<{ orders: Order[] }>('GET', '/orders')).orders,

  confirm: (conversationId: string | undefined, confirmationId: string) =>
    request<PlaceResult>('POST', '/chat/confirm', { conversation_id: conversationId, confirmation_id: confirmationId }),
};
