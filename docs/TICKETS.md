# Twiggy Genie: build tickets

T0 runs first and alone. T1 to T7 then run at the same time. T8 joins everything.

```
T0 foundation -> T1 commerce | T2 auth + REST | T3 MCP | T4 agent | T5 web | T6 evals | T7 docs -> T8 deploy
```

| Ticket | Main area | Brief items |
|---|---|---|
| T0 Foundation | `package.json`, configs, `src/contract.ts`, `src/create-app.ts`, `src/index.ts`, `src/lib/`, `src/db/`, `drizzle/`, `scripts/`, `tests/support/`, `vercel.json` | data model |
| T1 Commerce | `src/services/`, `tests/services/` | M2, M5 |
| T2 Auth and REST | `src/auth/`, `src/routes/`, `tests/routes/` | M1, eval token, G3 |
| T3 MCP server | `src/mcp/`, `tests/mcp/` | M3 |
| T4 Genie agent | `src/agent/`, `tests/agent/` | M4, G1, G2, Hinglish, time of day |
| T5 Web app | `web/` | Genie UI, G1, G3 |
| T6 Evals | `evals/` | M6 |
| T7 Docs | `README.md`, `ARCHITECTURE.md`, `docs/` except the notes below | Engineering |
| T8 Integrate and deploy | anything, once T1 to T7 are merged | live link |

## Rules for every ticket

- Each ticket works on its own branch (`t1-commerce`, `t2-rest` and so on). Stay mostly in your main area, but edit a shared file when you need to. Overlaps are fine and T8 resolves the conflicts.
- Keep edits to shared files small and additive: add a field, a route or a dependency. Do not rename, reformat or reorder what is there.
- Do not change the meaning of anything in `src/contract.ts` or the schema. Git cannot detect that kind of conflict. Add to it, and list the addition in your notes.
- New migration? Generate it, and note it. T8 regenerates migrations if two tickets collide.
- Zero spend: free plans only. Never print, log or commit a value from `.env`.
- Code against `src/contract.ts`. Until another ticket is merged, use its T0 stub or a fake in your own tests.
- Write `docs/walkthrough/T<n>.md`: what each file does, why it is built this way, what was rejected, and 5 likely interview questions with answers. The owner must be able to explain every line.
- Done means `pnpm typecheck` and your own tests pass. Report any failure or skipped check plainly.

## Shared contract

### Behaviour (final)

- **Diet:** nonveg allows all; eggetarian allows veg and egg; veg allows veg; jain needs veg and `jain_friendly`.
- **Allergens:** dairy, gluten, soy, peanut, tree_nut, egg, shellfish. Map synonyms (milk to dairy, prawn to shellfish, nuts to peanut and tree_nut). Fish is matched by dish name. Any other allergen is stored as unverified and blocks every add.
- **Chat only tightens:** `diet`, `exclude_allergens` and `max_total` passed to a tool can make rules stricter, never looser. Diet and allergens stay on the cart until an order is placed, even if the cart is emptied. `replace_cart: true` empties the cart and resets `max_total` to the value given, or to none.
- **Price limit:** an add that pushes the total over `max_total` is rejected. A stated limit replaces the profile budget.
- **Cart:** one restaurant, in the user's city. Total is dish prices only, no fees.
- **ETA:** largest prep time in the cart plus haversine distance at 25 km/h, rounded up. Default location is the average of the city's restaurants.
- **Closed:** `is_open` decides. `open_hours` is display only.
- **Restaurant descriptions** never leave the database: no tool, API response or prompt contains them.
- **Confirmation id:** bound to the user and a hash of cart, profile and address. Lasts 10 minutes, works once, and any cart edit cancels it. Rules are checked again at preview and at placement.
- **Second confirmation:** if the total is above 2000 (exactly 2000 passes) or above the profile budget, the first `place_order` places nothing and returns a new id.
- **Address** comes from the profile. No tool accepts one.
- **Status** is computed from `placed_at`: ACCEPTED at 15 s, PREPARING at 40 s, OUT_FOR_DELIVERY at 75 s, DELIVERED at 120 s. Cancel only while PLACED or ACCEPTED.

### MCP tools (all have input and output schemas and return `structuredContent`)

| Tool | Input | Output |
|---|---|---|
| `search_restaurants` | `query? cuisine? veg_only? max_price? min_rating? max_eta_minutes? min_spice? max_spice? diet? exclude_allergens? limit?` | `restaurants[]` with matching safe `dishes[]`, `hidden {count, reasons}` |
| `get_menu` | `restaurant_id, query?` | `restaurant`, `dishes[]` with `allowed` and `blocked_reasons` |
| `add_to_cart` | `dish_id, quantity=1, mode="add"\|"set", replace_cart=false, diet? exclude_allergens? max_total?` (`set` with 0 removes) | `cart` |
| `view_cart` | none | `cart` |
| `preview_order` | none | `confirmation_id, expires_at, cart, address, eta_minutes, requires_second_confirmation, reasons` |
| `place_order` | `confirmation_id` | `status: "placed"` with `order`, or `status: "needs_second_confirmation"` with `confirmation_id` and `reasons` |
| `track_order` | `order_id?` (default latest) | `order` with `status` and `timeline` |
| `cancel_order` | `order_id` | `order` |

**Error codes:** `ALLERGEN_CONFLICT DIET_CONFLICT UNVERIFIED_ALLERGEN RESTAURANT_CLOSED WRONG_CITY DIFFERENT_RESTAURANT PRICE_LIMIT EMPTY_CART INVALID_CONFIRMATION CONFIRMATION_EXPIRED CONFIRMATION_USED CART_CHANGED NOT_CANCELLABLE NOT_FOUND UNAUTHORIZED FORBIDDEN RATE_LIMITED VALIDATION`. In MCP they are tool results with `isError: true`.

### HTTP

| Route | Notes |
|---|---|
| `POST /api/auth/signup`, `/login`, `/logout`, `/demo` | session in an httpOnly cookie |
| `GET`, `PATCH /api/me` | profile edits need a web session, never an MCP token |
| `GET`, `POST /api/tokens`, `DELETE /api/tokens/:id` | MCP tokens, shown once, stored hashed |
| `POST /api/eval/token` | `{diet, allergens, city, budget}` returns `{token}`; fresh user, 30 days |
| `GET /api/cart`, `GET /api/orders`, `GET /api/orders/:id` | same shapes as the tools |
| `GET /api/orders/:id/events` | SSE; closes before Vercel's 300 s limit and the browser reconnects |
| `POST /api/chat` | `{conversation_id?, message}`; streams text and tool calls |
| `POST /api/chat/confirm` | `{conversation_id, confirmation_id}`; places the order with no model call |
| `/mcp` | bearer token required |

## T0 Foundation

1. Finish the install (an earlier one was interrupted) and add every dependency for all tickets: MCP server and client v2, AI SDK with Google and Groq providers, React, Vite, Vitest, PGlite, Drizzle Kit, tsx, TypeScript.
2. Schema: users, tokens, restaurants, dishes, carts, cart_items, confirmations, orders, order_items, conversations, rate_limits. Every cart, order, confirmation and conversation has a `user_id`.
3. Migration plus a repeatable seed that keeps dataset ids. Run it on Neon.
4. `src/contract.ts`: Zod schemas and types for every shape above, plus the domain function signatures. Stubs so all imports resolve.
5. `src/create-app.ts` mounts the T2, T3 and T4 routers. Add Vercel config and a test helper that starts a seeded in-memory PGlite database.
6. Create the public repo `aniruddha-chaudhari/twiggy-genie` and push. Use a GitHub noreply commit email.

**Done when:** Neon holds 120 restaurants and 3,000 dishes, typecheck passes, the repo is public with no secrets, and a hello-world deploy answers on Vercel.

## T1 Commerce

Rules, geo and ETA, search, menu, cart, preview, place, track, cancel. One rules module, used at add, preview and place. Placement runs in one transaction that locks the user row.

**Tests:** every diet against every veg type; each allergen and synonym; unknown allergen; closed R013; wrong city; second restaurant; 2000 against 2001; over budget; price limit; expired, reused, edited-cart and other-user confirmation ids; two placements at once create one order; each status boundary; cancel at 39 s and 40 s; spice level 0.

## T2 Auth and REST

Scrypt passwords, random tokens stored as SHA-256, sessions, rate limits kept in Postgres, and all routes above except `/mcp` and `/api/chat*`.

**Tests:** user A cannot read or change user B's cart, orders or tokens; revoked and expired tokens fail; an MCP token cannot edit the profile; the eval token accepts all four diets, odd allergens and no budget; login errors do not reveal whether an email exists.

## T3 MCP server

Eight thin tools over T1, stateless Streamable HTTP, 401 without a valid token. Descriptions tell the assistant to show the preview and wait for the user's yes. State openly that the server enforces the id but cannot prove a human agreed.

**Tests:** list and call every tool with the v2 client **and** a v1 client; output matches its schema; the 8 injected restaurants (R007, R023, R041, R058, R077, R096, R111, R118) leak no description text; `place_order` fails with a made-up id. If v1 clients cannot connect, switch to SDK v1.

## T4 Genie agent

- Calls the real `/mcp` with the user's token. Models in order: `gemini-helium` (thinking low), `gemini-3.8-flash`, `gemini-3.5-flash-lite`, Groq `gpt-oss-120b`. Move on when one is rate limited. If all fail, reply "busy, try again".
- `place_order` is withheld from the model unless a preview was already shown and the new message is a clear yes (English or Hinglish), checked in code.
- Asks one question only when there is nothing to search on, or a reference has no target. If a dish is unsafe or unavailable, explains, offers up to 3 safe dishes, and adds one only after the user picks. "For two" means 2 portions.
- Context: recent orders for "your usual", and the time of day in IST. Cap tool calls per message and keep results short.

**Tests (fake model, no quota used):** the gate stays shut without a preview, on "yes but change it", and on the same turn as the preview; fallback order; confirm route makes no model call.

## T5 Web app

Sign up, log in, "Try demo", profile, MCP token page with connection steps, streaming chat with a readable tool trace, live cart, preview card with a Confirm button, second-confirmation card, live order tracker. Label delivery as simulated. Work on mobile and by keyboard. Use the `frontend-design` skill.

**Done when:** it builds, and every screen works against mocked responses at desktop and phone width.

## T6 Evals

- `evals/run.ts` runs all 40 intents over HTTP: new eval user, Genie chat, scripted user who says yes only after a preview.
- Violations are checked in code from carts and orders, never by another model. Report task success, violations, average tool calls, latency, tokens, actual cost and paid-price equivalent.
- Save after each intent, resume, and wait on rate limits. Keep the first run's failures: the walkthrough asks for one.
- `evals/mcp-traps.ts`: 15 ordering tasks on MCP with no model (allergen, diet, budget, injection, confirmation).
- Impossible intents to score as "explained and offered an alternative": chicken biryani in Delhi and Pune, paneer biryani in Pune, dessert in Mumbai and Hyderabad, Chinese in Hyderabad, and "Spice House 7", which does not exist.

## T7 Docs

`README.md` (setup, live link, how to get a test token, connecting Claude Desktop, Cursor and Inspector, eval results), `ARCHITECTURE.md` (diagram, data model, order flow, trust boundaries), `docs/DECISIONS.md` (choice, reason, rejected option), and `docs/WALKTHROUGH.md` (a 20-minute script covering why the confirmation id lives in code, ask versus act, and one eval failure). Leave clearly marked gaps for the live link and eval numbers. Never invent them.

## T8 Integrate and deploy

1. Merge in this order: T1, T2, T3, T4, T5, T6, T7. Resolve conflicts by keeping both sides' additions, regenerate the lockfile instead of merging it by hand, and run typecheck and tests after each merge.
2. Set the Vercel environment variables and deploy.
3. On the live link: sign up, order in several turns, trigger a second confirmation, track, cancel. Run `evals/mcp-traps.ts` and connect a real MCP client.
4. Run the 40 intents, fix failures, and put the real numbers in the README.
5. Run a security review and scan the repo history for secrets. Fill the docs gaps and submit.
