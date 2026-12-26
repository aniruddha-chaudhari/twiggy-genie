# Twiggy Genie

Order food from any AI assistant over MCP, or from Genie, Twiggy's own chat.

Twiggy Genie has three parts that share one set of rules:

- **A commerce API.** Search, cart, preview, order, track and cancel. It covers 120 restaurants and 3,000 dishes in 6 Indian cities.
- **An MCP server** at `/mcp`. Claude Desktop, Cursor or any MCP client can order through it.
- **Genie**, a web chat agent. It uses the same MCP tools as everyone else.

The main idea: **the AI suggests, the code decides.** Diet, allergy, budget and confirmation rules are checked in code. A model cannot switch them off.

Ordering and delivery are simulated. No money moves and no food arrives.

**Live link:** https://twiggy-genie-tau-one.vercel.app

**Read next:** [ARCHITECTURE.md](ARCHITECTURE.md) (how it works), [docs/DECISIONS.md](docs/DECISIONS.md) (why), [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) (a 20-minute tour of the code).

## Test logins

No password is needed to try the app.

| Who | How to get in |
|---|---|
| A person, in the browser | Open the [live link](https://twiggy-genie-tau-one.vercel.app) and press **Try demo**. It makes a fresh demo user: vegetarian, allergic to peanut, in Bengaluru, with no budget |
| A script or MCP client | `POST /api/eval/token` with any profile. See [Get a test token](#get-a-test-token) |
| Sign-up and login | Press **Create an account instead**. Any email works, and no mail is sent. The password needs 8 characters |

## Feature status

The codes are from the brief.

| Item | Status | Notes |
|---|---|---|
| M1 Auth and profile | Done | Sign up, log in, address, diet, allergies, budget. Data is kept per user |
| M2 Commerce API | Done | Over REST and MCP, both calling one service. See [REST API](#rest-api) |
| M3 MCP server | Done | Eight tools with input and output schemas. Checked with MCP Inspector and `mcp-remote`, not with the Claude Desktop or Cursor apps |
| M4 Genie agent | Done | Multi-turn edits, one clarifying question, preview before every order |
| M5 Guardrails in code | Done | See [ARCHITECTURE.md](ARCHITECTURE.md#trust-boundaries) |
| M6 Evals | Done | All 40 intents. See [Eval results](#eval-results) |
| G1 Streaming and tool trace | Done | |
| G2 "My usual" | Done | Genie reads recent orders |
| G3 Live tracking | Done | Server-sent events |
| Bonus: Hinglish | Done | Chat, price limits and yes or no |
| Bonus: time of day | Small | "Lunch" or "dinner" is read from the time in India. Not tested on its own |
| Bonus: voice, group orders, weather | Not built | |

## Folder guide

| Folder | What it holds |
|---|---|
| `src/contract.ts` | Shapes shared by REST, MCP, the agent and the web app |
| `api/index.ts` | The one Vercel function. It loads `src/index.ts` |
| `src/index.ts`, `src/create-app.ts` | The production app, and the function that wires the backend together |
| `src/db/` | Schema, connection, dataset seed |
| `src/services/` | Business rules: search, cart, confirmation, orders, diet and allergy checks |
| `src/auth/` | Passwords, tokens, sessions |
| `src/routes/` | REST API |
| `src/mcp/` | MCP server at `/mcp` |
| `src/agent/` | Genie, the chat agent |
| `web/` | React app, built into `public/` |
| `tests/` | Mirrors `src/` |
| `evals/` | Runs the 40 sample intents end to end |
| `scripts/` | Local server and database setup |
| `data/` | The dataset, unchanged |
| `docs/` | Tickets, decisions and walkthrough notes |

## Run locally

You need Node 24, pnpm and a Postgres database. A free Neon database works.

```
pnpm install
cp .env.example .env    # fill in the values
pnpm db:setup           # migrate and seed
pnpm dev                # API on :3000
pnpm dev:web            # web app, in a second terminal
```

| Variable | Needed? | What it is |
|---|---|---|
| `DATABASE_URL` | Yes | Postgres connection string. On Neon, use the pooled one |
| `GEMINI_API_KEY` | For Genie's chat | Google AI Studio key, from a project with no billing attached |
| `GROQ_API_KEY` | No | A backup model for Genie's chat |

The commerce API and the MCP server make no model calls, so they work without an AI key.

`pnpm db:setup` is safe to run again. It updates the dataset rows in place and keeps their ids.

## Get a test token

Every MCP call needs a token. There are two ways to get one.

**1. One request.** This creates a new test user and returns a token that lasts 30 days. No sign-up is needed.

```
curl -X POST https://twiggy-genie-tau-one.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The same in PowerShell:

```powershell
Invoke-RestMethod -Method Post -Uri https://twiggy-genie-tau-one.vercel.app/api/eval/token -ContentType 'application/json' -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The answer is `{"token":"twg_..."}`.

- `diet` is `jain`, `veg`, `eggetarian` or `nonveg`.
- `city` is `Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai` or `Pune`.
- `allergens` and `budget` can be left out.
- Known allergens are dairy, gluten, soy, peanut, tree_nut, egg, shellfish and fish. Any other allergy blocks adding food, because the dataset cannot tell us what is safe.

**2. The web app.** Sign up or press "Try demo", open the MCP tokens page and create a token. It is shown once. You can revoke it on the same page.

These use the live site. For a local server, replace the address with `http://localhost:3000`.

A token works like a password for that user's cart and orders. Do not commit it.

## Connect an MCP client

Checked on the live link on 24 Dec 2026: MCP Inspector 2.20.0, and `mcp-remote` 0.19.1, the bridge that Claude Desktop uses. The automated tests also order through the official MCP SDK, versions 1 and 2. The Claude Desktop and Cursor apps themselves were not tested.

### Claude Desktop

Its config file starts local programs only. The `mcp-remote` package is a small local program that passes calls on to our server. You need Node installed.

1. Open Settings, then Developer, then Edit Config.
2. Add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://twiggy-genie-tau-one.vercel.app/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer twg_YOUR_TOKEN" }
    }
  }
}
```

3. Quit Claude Desktop fully and open it again.

There is no space after `Authorization:` on purpose. On Windows, spaces inside `args` can break the command, so the value with a space sits in `env`.

Claude can also add a remote server as a custom connector. That connection comes from Anthropic's servers, so it cannot reach `localhost`. If the dialog offers "API key", paste the token and send it as "Authorization: Bearer".

### Cursor

Add this to `.cursor/mcp.json` in a project, or to `~/.cursor/mcp.json` for all projects:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-tau-one.vercel.app/mcp",
      "headers": { "Authorization": "Bearer twg_YOUR_TOKEN" }
    }
  }
}
```

### MCP Inspector

List the tools from a terminal:

```
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-tau-one.vercel.app/mcp --transport http --method tools/list --header "Authorization: Bearer twg_YOUR_TOKEN"
```

Or run `npx @modelcontextprotocol/inspector` for the web page. Choose the HTTP transport, enter the `/mcp` address and add the same `Authorization` header.

### Try it

Ask: *"Find me something spicy under 300 and show me the order before you place it."*

The assistant should search, add a dish, show a preview and wait for your yes.

## The eight tools

| Tool | What it does |
|---|---|
| `search_restaurants` | Finds restaurants and safe dishes, and says why others were hidden |
| `get_menu` | Shows one menu, with each dish marked allowed or blocked |
| `add_to_cart` | Adds, changes or removes a dish |
| `view_cart` | Shows the cart and the rules in force |
| `preview_order` | Shows the final order and returns a `confirmation_id` |
| `place_order` | Places the order. It needs that `confirmation_id` |
| `track_order` | Shows the order status |
| `cancel_order` | Cancels, in the first 40 seconds only |

## REST API

Send the token as `Authorization: Bearer twg_...`. The web app's session cookie works too.

| Route | What it does |
|---|---|
| `GET /api/restaurants` | Search. Filters: `query`, `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `diet`, `exclude_allergens`, `limit` |
| `GET /api/restaurants/:id/menu` | One menu, with each dish marked allowed or blocked |
| `GET /api/cart` | The cart and the rules in force |
| `POST /api/cart/items` | Add, change or remove a dish: `{"dish_id":"D0001","quantity":1}` |
| `POST /api/orders/preview` | Returns a `confirmation_id` |
| `POST /api/orders` | Places the order: `{"confirmation_id":"..."}` |
| `GET /api/orders`, `GET /api/orders/:id` | Orders and their status |
| `GET /api/orders/:id/events` | Live status, as server-sent events |
| `POST /api/orders/:id/cancel` | Cancels, in the first 40 seconds only |

```
curl "https://twiggy-genie-tau-one.vercel.app/api/restaurants?max_price=300&min_rating=4" -H "Authorization: Bearer twg_YOUR_TOKEN"
```

The other routes are for accounts (`/api/auth/*`, `/api/me`, `/api/tokens`) and chat (`/api/chat`).


```
pnpm typecheck
pnpm test
pnpm build
```

The tests need no database, no internet and no AI key. They run on PGlite, which is Postgres in memory, with the real migrations and the full dataset.

There are two evals. Both test a running server from the outside.

| Command | What it does | Uses an AI model? |
|---|---|---|
| `pnpm eval` | Runs the 40 sample intents through Genie | Yes, so it uses the free daily quota |
| `pnpm eval:mcp` | Runs 15 tricky ordering tasks straight on `/mcp` | No |

Both take the server address: `pnpm eval --base https://twiggy-genie-tau-one.vercel.app`. Without it they use `http://localhost:3000`. `pnpm eval` saves after each intent, so running it again continues where it stopped.

Code decides pass or fail by reading the carts, orders and tool calls. No AI model marks the results.

## Eval results

Run on the live site on 24 December 2026, with free models only.

| Measure | Result |
|---|---|
| Intents run, out of 40 | 40 |
| Task success | 39 of 40 (98%) |
| Constraint violations | 0 |
| Average tool calls | 3.6 per intent |
| Latency, median and p95 | 1.8 s and 6.1 s per message |
| Tokens | 455,529 in and 8,322 out, about 11,600 per intent |
| Actual cost, and cost at paid prices | ₹0, and $0.16 for all 40 |
| MCP tasks passed, out of 15 | 15 |

Messages by model: `gemini-3.5-flash-lite` 64, `gemini-3.1-flash-lite` 18, `gemini-3-flash-preview` 12, `gpt-oss-120b` 5. The first two models in the list were overloaded or out of free quota during the run.

**This is the third full run.** We fixed what each run showed, on the same 40 intents, so expect a lower score on new requests.

| Run | Passed | Violations | What we changed after it |
|---|---|---|---|
| 1 | 35 of 40 | 1 | Code reads the price limit from the user's words. An empty search returns alternatives |
| 2 | 36 of 40 | 0 | Code picks the reply language. Qwen was removed, because it named dishes it never searched for |
| 3 | 39 of 40 | 0 | A user can raise a stated limit by naming a new amount |

The marker changed too: it now also accepts "not found" and the Hinglish "nahi" as a refusal. It had marked three correct refusals as failures: #6 in run 1, and #5 and #15 in run 2. In those two, the reply was also in the wrong language.

**The one failure** is #34, "a dessert under 150" in Hyderabad. No open restaurant there has a safe veg dish at that price. Genie said so and ordered nothing. It fails because the marker also wants a safe alternative by name in the first reply.

**After run 3** we also tested the whole app by hand and fixed five Genie problems, listed in [docs/walkthrough/T8.md](docs/walkthrough/T8.md). We then ran 8 of the 40 intents again, and all 8 passed. The full set was not run again on that version.

Every conversation is saved in [evals/results/](evals/results/).

## AI usage log

This project was built with AI. Almost all of the code, tests and documents were written by **Claude Code** (Claude Opus 5.6, and Claude Sonnet 5.6 for the last submission check), 24 to 26 December 2026.

| Step | What the AI did | My part |
|---|---|---|
| Plan | Asked me rounds of questions and recommended answers | I set zero spend and free models only, picked Gemini Helium as the main model, and approved the recommendations |
| Foundation | Wrote the schema, the shared contract and the ticket list ([docs/TICKETS.md](docs/TICKETS.md)) | Asked for tickets that could run in parallel |
| Build | Seven parallel Claude Code sessions, one per ticket | Started them and approved the merge |
| Deploy and test | Merged, deployed, ran the evals and tested the live site | Added the API keys myself and asked for end-to-end testing |
| Docs | Wrote the README, architecture, decisions and walkthrough notes | Asked for them to be kept up to date |

**Where the AI was wrong, and testing caught it:**

- A model forgot a price limit and a ₹272 dish was ordered for "a dessert under 150". Code now reads the limit (decision 20).
- A model emptied a cart without asking. Code now blocks that (decision 22).
- A model said it had removed an allergy from the profile. It had not. The prompt now forbids the claim.

More are listed in [docs/walkthrough/T8.md](docs/walkthrough/T8.md).

**AI inside the product:** Genie runs on free Gemini models, with `gpt-oss-120b` on Groq as backup. The API, the MCP server and the eval marking use no AI model.

## Known limits

- **The MCP server cannot prove a person said yes.** It checks that the `confirmation_id` is real, unused and matches the cart. An outside assistant could still call `preview_order` and then `place_order` without asking you. Genie's own chat has an extra check for this. See [ARCHITECTURE.md](ARCHITECTURE.md#what-the-confirmation-id-does-not-prove).
- **Allergy checks are only as good as the dataset.** We read its labels. Fish has no label, so it is matched by dish name. Do not rely on this for a real allergy.
- **Delivery is a simulation.** Every order finishes in 2 minutes, whatever its ETA says.
- **The total is dish prices only.** The dataset has no delivery fee or tax.
- **Opening hours are display only.** The `is_open` field decides if a restaurant takes orders.
- **Free model quotas are small.** Genie tries six models. If all are busy, it says so and asks you to try again.
- **The first request after a quiet time is slower.** The free database sleeps after 5 minutes and wakes on the next query.
- **Genie can be slow at busy times.** Google's free models are often overloaded. The first message may wait about 12 seconds before a working model answers. Later messages skip the busy ones.
