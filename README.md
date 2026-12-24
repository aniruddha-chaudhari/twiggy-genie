# Twiggy Genie

Order food from any AI assistant over MCP, or from Genie, Twiggy's own chat.

## Folder guide

| Folder | What it holds |
|---|---|
| `src/contract.ts` | Shapes shared by REST, MCP, the agent and the web app |
| `src/index.ts`, `src/create-app.ts` | Vercel entry file, and the function that wires the backend together |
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

```
pnpm install
cp .env.example .env    # fill in the values
pnpm db:setup           # migrate and seed
pnpm dev                # API on :3000
pnpm dev:web            # web app, in a second terminal
```

Checks: `pnpm typecheck`, `pnpm test`, `pnpm build`.
