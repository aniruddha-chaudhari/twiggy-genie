/** The HTTP calls both scripts need. */
import type { Cart, Order } from '../../src/contract.js';
import { readReply, Unavailable, type Reply } from './chat-stream.js';
import type { EvalProfile } from './dataset.js';

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const MAX_TRIES = 5;

/** Waits and tries again on 429 and 503. These replies come before any work, so repeating is safe. */
export async function request(url: string, init: RequestInit, wait = sleep): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(180_000) }).catch((err: Error) => {
      throw new Unavailable(`${new URL(url).pathname} did not answer: ${err.message}`);
    });
    if (res.ok) return res;
    if ((res.status !== 429 && res.status !== 503) || attempt === MAX_TRIES) {
      throw new Unavailable(`${new URL(url).pathname} returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const seconds = Number(res.headers.get('retry-after')) || 15 * 2 ** (attempt - 1);
    console.log(`  ${res.status} from the server, waiting ${seconds} s`);
    await wait(Math.min(seconds, 300) * 1000);
  }
}

export async function newUserToken(base: string, profile: EvalProfile): Promise<string> {
  const res = await request(`${base}/api/eval/token`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profile),
  });
  return ((await res.json()) as { token: string }).token;
}

export function apiFor(base: string, token: string) {
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const get = async (path: string) => (await request(base + path, { headers })).json() as Promise<any>;
  return {
    cart: async (): Promise<Cart> => (await get('/api/cart')).cart,
    orders: async (): Promise<Order[]> => (await get('/api/orders')).orders,
    async chat(message: string, conversationId: string | undefined, reply: Reply) {
      const body = JSON.stringify({ message, conversation_id: conversationId });
      // Time spent waiting for a rate limit is not Genie's latency, so restart the clock after a wait.
      let begun = Date.now();
      const res = await request(`${base}/api/chat`, { method: 'POST', headers, body }, async (ms) => {
        await sleep(ms);
        begun = Date.now();
      });
      await readReply(res, reply);
      return Date.now() - begun;
    },
  };
}
