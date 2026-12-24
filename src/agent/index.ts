import { createUIMessageStream, createUIMessageStreamResponse, type ModelMessage } from 'ai';
import { and, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import { bearer, resolveToken } from '../auth/tokens.js';
import type { Deps } from '../create-app.js';
import type { City } from '../contract.js';
import { conversations, users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { loadCooldowns, saveCooldowns } from './cooldowns.js';
import { isClearYes, mayReplaceCart } from './gate.js';
import { limitInForce } from './limit.js';
import { defaultModels, type Candidate } from './models.js';
import { isHinglish, placeText, systemPrompt } from './prompt.js';
import { connectMcp, type ConnectMcp } from './tools.js';
import { runTurn } from './turn.js';

const ChatInput = z.object({ conversation_id: z.uuid().optional(), message: z.string().trim().min(1).max(1000) });
const ConfirmInput = z.object({ conversation_id: z.uuid(), confirmation_id: z.string().min(1).max(200) });

const HISTORY_TURNS = 8;

/** Tests replace these two, so they need no network and no model quota. */
export type AgentOptions = { models?: Candidate[]; connect?: ConnectMcp };

/** /api/chat and /api/chat/confirm. */
export function chatRoutes({ db, commerce }: Deps, { models, connect = connectMcp }: AgentOptions = {}) {
  const app = new Hono();

  async function signIn(c: Context) {
    const token = getCookie(c, 'twiggy_session') ?? bearer(c.req.header('Authorization'));
    const auth = await resolveToken(db, token);
    if (!auth || !token) throw new AppError('UNAUTHORIZED', 'Please sign in');
    return { userId: auth.userId, token };
  }

  async function loadConversation(userId: string, id: string) {
    const [row] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
    if (!row) throw new AppError('NOT_FOUND', 'Conversation not found');
    return row;
  }

  const save = (id: string, messages: unknown[], pendingConfirmationId: string | null) => db.update(conversations)
    .set({ messages, pendingConfirmationId, updatedAt: new Date() }).where(eq(conversations.id, id));

  app.post('/', async (c) => {
    const { userId, token } = await signIn(c);
    const input = ChatInput.parse(await c.req.json().catch(() => null));
    const conversation = input.conversation_id
      ? await loadConversation(userId, input.conversation_id)
      : (await db.insert(conversations).values({ userId }).returning())[0]!;
    const { id } = conversation;

    // The order gate. A preview can be answered only by the very next message, and only by a clear yes.
    const approvedConfirmationId = isClearYes(input.message) ? conversation.pendingConfirmationId : null;
    const history = [...conversation.messages as ModelMessage[], { role: 'user' as const, content: input.message }];
    await save(id, history, null); // closed again before the model runs

    const [[profile], recentOrders, cart, cooldowns] = await Promise.all([
      db.select().from(users).where(eq(users.id, userId)),
      commerce.listOrders(userId, 5).catch(() => []), // helpful, but the chat works without them
      commerce.viewCart(userId).then((result) => result.cart).catch(() => null),
      loadCooldowns(db),
    ]);
    const system = systemPrompt({
      profile: { ...profile!, city: profile!.city as City, unverified_allergens: profile!.unverifiedAllergens },
      recentOrders,
      cart,
      canPlaceOrder: approvedConfirmationId !== null,
      hinglish: isHinglish(input.message),
    });

    const stream = createUIMessageStream({
      onError: () => 'Something went wrong. Please try again.',
      execute: async ({ writer }) => {
        writer.write({ type: 'start', messageMetadata: { conversation_id: id } });
        const mcp = await connect(mcpUrl(c), token);
        try {
          const turn = await runTurn({
            mcp, models: models ?? defaultModels(), cooldowns, system, messages: recentTurns(history),
            approvedConfirmationId, priceLimit: limitInForce(history), budget: profile!.budget,
            mayReplaceCart: mayReplaceCart(history), writer,
          });
          await Promise.all([
            save(id, [...history, ...turn.newMessages], turn.pendingConfirmationId),
            saveCooldowns(db, cooldowns),
          ]);
          writer.write({ type: 'finish', messageMetadata: { conversation_id: id, ...turn.metadata } });
        } finally {
          await mcp.close().catch(() => {});
        }
      },
    });
    return createUIMessageStreamResponse({ stream, headers: { 'x-conversation-id': id } });
  });

  /** The Confirm button. The click is the user's agreement, so no model is involved. */
  app.post('/confirm', async (c) => {
    const { userId } = await signIn(c);
    const input = ConfirmInput.parse(await c.req.json().catch(() => null));
    const conversation = await loadConversation(userId, input.conversation_id);
    const result = await commerce.placeOrder(userId, { confirmation_id: input.confirmation_id });
    const message = placeText(result);
    // Written to the chat, so Genie knows about it in the next turn.
    await save(conversation.id, [
      ...conversation.messages,
      { role: 'user', content: '(pressed the Confirm button)' },
      { role: 'assistant', content: message },
    ], result.confirmation_id ?? null);
    return c.json({ ...result, message });
  });

  return app;
}

/** The model sees the last few turns. Cutting at a user message keeps each tool call with its result. */
function recentTurns(messages: ModelMessage[]) {
  const starts = messages.flatMap((message, index) => (message.role === 'user' ? [index] : []));
  return messages.slice(starts.at(-HISTORY_TURNS) ?? 0);
}

/** Genie calls the /mcp of the same deployment. Vercel ends HTTPS before our code, so the scheme is set here. */
function mcpUrl(c: Context) {
  if (process.env.MCP_URL) return process.env.MCP_URL;
  const url = new URL('/mcp', c.req.url);
  if (process.env.VERCEL) url.protocol = 'https:';
  return url.href;
}
