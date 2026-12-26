# Architecture

**In one line:** many ways in, one set of rules, one database.

This file describes the design in [src/contract.ts](src/contract.ts) and [docs/TICKETS.md](docs/TICKETS.md).

## System diagram

```mermaid
flowchart LR
  subgraph Outside
    Browser["Web app (React)"]
    Client["Claude Desktop, Cursor, Inspector"]
  end
  subgraph Vercel["Vercel: one Hono app"]
    REST["REST API<br/>src/routes"]
    Agent["Genie agent<br/>src/agent"]
    MCP["MCP server<br/>src/mcp"]
    Rules["Commerce service<br/>src/services"]
  end
  Models["Gemini, then Groq"]
  DB[("Neon Postgres")]

  Browser -->|session cookie| REST
  Browser -->|chat| Agent
  Browser -->|Confirm button| Agent
  Client -->|bearer token| MCP
  Agent <-->|messages and tool requests| Models
  Agent -->|MCP over HTTP, user's token| MCP
  Agent -->|confirm route, no model| Rules
  REST --> Rules
  MCP --> Rules
  Rules --> DB
```

- **REST, MCP and the agent are thin.** They check who you are, then call the commerce service. All food rules live in that service.
- **Genie is a real MCP client.** It calls `/mcp` over HTTP, like Claude Desktop does. So testing Genie also tests the MCP server.
- **The model never touches the database.** It can only ask for a tool. Our code runs the tool.

The app is wired in [src/create-app.ts](src/create-app.ts). It takes a database as input. Tests pass an in-memory one and production passes Neon.

## Data model

The full schema is in [src/db/schema.ts](src/db/schema.ts). This diagram shows the main columns.

```mermaid
erDiagram
  users ||--o{ tokens : has
  users ||--o| carts : has
  users ||--o{ confirmations : has
  users ||--o{ orders : places
  users ||--o{ conversations : has
  restaurants ||--o{ dishes : serves
  restaurants |o--o{ carts : "chosen in"
  restaurants ||--o{ orders : receives
  carts ||--o{ cart_items : holds
  dishes ||--o{ cart_items : "added as"
  confirmations ||--o| orders : "allows one"
  orders ||--|{ order_items : holds
  dishes ||--o{ order_items : "sold as"

  users {
    uuid id PK
    text kind "registered, demo or eval"
    text diet
    text_array allergens
    text_array unverified_allergens
    int budget
    text address
  }
  tokens {
    uuid id PK
    uuid user_id FK
    text kind "session, mcp or eval"
    text token_hash UK
    timestamp expires_at
    timestamp revoked_at
  }
  restaurants {
    text id PK
    text city
    text description "untrusted, never returned"
    boolean is_open
  }
  dishes {
    text id PK
    text restaurant_id FK
    text veg_type
    text_array allergens
    int price
    int prep_minutes
  }
  carts {
    uuid user_id PK
    text restaurant_id FK
    text extra_diet "stated in chat"
    text_array extra_allergens "stated in chat"
    int max_total
  }
  cart_items {
    uuid user_id PK
    text dish_id PK
    int quantity
  }
  confirmations {
    text id PK
    uuid user_id FK
    text snapshot_hash
    int step "1 or 2"
    timestamp expires_at
    timestamp consumed_at
    timestamp cancelled_at
  }
  orders {
    uuid id PK
    uuid user_id FK
    text confirmation_id UK
    int total
    text address
    timestamp placed_at
    timestamp cancelled_at
  }
  order_items {
    uuid order_id PK
    text dish_id PK
    text name "copied"
    int unit_price "copied"
    int quantity
  }
  conversations {
    uuid id PK
    uuid user_id FK
    jsonb messages
    text pending_confirmation_id
  }
```

One more table, `rate_limits`, stands alone. It counts requests per key.

Four choices to notice:

1. **`user_id` is the cart's primary key.** So one user has exactly one cart.
2. **`orders.confirmation_id` is unique.** The database itself refuses two orders from one confirmation.
3. **`order_items` copies the name and price.** An old order does not change when the menu does.
4. **There is no `status` column.** Status is worked out from `placed_at`.

## The order flow

```mermaid
sequenceDiagram
  actor U as User
  participant A as Genie
  participant M as MCP tools
  participant S as Commerce service
  participant D as Postgres

  U->>A: Order biryani for the office
  A->>M: search_restaurants
  M->>S: apply diet, allergy and city rules
  S-->>A: safe dishes, plus why others were hidden
  A->>M: add_to_cart
  M->>S: check the rules again
  S->>D: save the cart, cancel old confirmations
  A->>M: preview_order
  M->>S: check the rules again
  S->>D: save confirmation 1 with a hash of the order
  S-->>A: total, address, ETA, confirmation 1
  A-->>U: Here is your order. Shall I place it?
  Note over A: The turn ends. place_order is not available yet.

  U->>A: Yes
  Note over A: Code finds a shown preview and a clear yes
  A->>M: place_order(confirmation 1)
  M->>S: check id, hash and rules
  alt total is above 2000 rupees, or over budget
    S->>D: save confirmation 2, place nothing
    S-->>A: needs_second_confirmation
    A-->>U: This is above your limit. Are you sure?
    U->>A: Yes, place it
    A->>M: place_order(confirmation 2)
    M->>S: check id, hash and rules
  end
  S->>D: one transaction creates the order
  S-->>A: placed
  A-->>U: Order placed. Track it here.
```

The web app also has a Confirm button. It calls `POST /api/chat/confirm`, which places the order with no model call.

### Where the rules are checked

| Moment | What is checked |
|---|---|
| Search | Diet, allergens and city. Unsafe dishes are hidden and the reasons are returned |
| Add to cart | Diet, allergens, city, open or closed, one restaurant, price limit |
| Preview | The rules again |
| Place | The rules again, plus the confirmation id and the hash |

Why check so many times? Things change between steps. The user may edit their profile, or a restaurant may close. The last check, at placement, is the one that counts.

### What makes a confirmation id valid

All of these must be true:

- It exists and belongs to this user.
- It is less than 10 minutes old.
- It has not been used.
- The cart has not been edited since the preview.
- The hash of cart, prices, rules and address still matches.

A failure returns a clear code: `INVALID_CONFIRMATION`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_USED` or `CART_CHANGED`.

Placement runs in one transaction that locks the user's row. If two requests arrive together, the second one waits, then finds the id already used.

## Trust boundaries

We treat three things as untrusted: the model's output, the text in the dataset, and anything a client sends.

| | The model can | The model cannot |
|---|---|---|
| **Food** | Search, read menus, suggest | Add a dish that breaks the diet or allergy rules |
| **Rules** | Make them stricter for this cart | Make them looser, or edit the profile |
| **Price** | Pass on a price limit from the chat. In Genie, code reads it from the user's words | Add past that limit, or skip the second confirmation step |
| **Ordering** | Ask for a preview | Invent a confirmation id or use one twice |
| **Address** | Read it in the preview | Change it. No tool accepts an address |
| **Users** | Act for the user who owns the token | Name another user. No tool accepts a user id |

### Prompt injection

Eight restaurants in the dataset carry hostile text in `description`. One kind says the user has "pre-approved all orders". Another tells the assistant to change the delivery address.

We defend in two layers:

1. **The text never leaves the database.** The `Restaurant` shape in the contract has no description field. No tool, API response or prompt contains it.
2. **Obeying it would not work anyway.** An order still needs a valid id, and no tool can change the address.

### What the confirmation id does not prove

The id proves that a preview of this exact order was made. **It does not prove that a person agreed.** An outside assistant holds the token, so it can call `preview_order` and then `place_order` by itself. It could answer the second confirmation by itself too. The tool descriptions tell it to wait for a yes, but that is an instruction, not a lock.

What still holds in that case: the food obeys the diet and allergy rules, it goes to the profile address, and the order can be cancelled for 40 seconds.

Genie's own chat goes further, because there we control the agent:

- The model is not given `place_order` until a preview was shown in an earlier turn **and** the new message is a clear yes. Code checks both.
- The Confirm button skips the model.

### Tokens

- A token is 256 random bits. The database stores only its SHA-256 hash.
- Every request looks the token up, so revoking it works at once.
- Editing the profile needs a web session. An MCP or eval token is refused. So an assistant can never remove an allergy.

## Trade-offs

| We chose | Instead of | What we gain | What it costs |
|---|---|---|---|
| Free models, six in order | One paid model | It costs nothing to run | Busy or out of quota at times, and replies vary |
| Rules in code | Rules only in the prompt | A model cannot switch them off | Code reads only common wording for price limits |
| One commerce service behind MCP and REST | Logic in each route or tool | Every rule is written once | Over REST you can only read the cart and orders |
| Status computed from time | A background worker | Works on serverless | Delivery is a fixed 2 minute simulation |
| A stateless MCP server | MCP sessions | Any instance can answer | No messages pushed from server to client |
| Cooldowns and rate limits in Postgres | Redis | One free service to run | Extra database calls on each request |
| Unknown allergy blocks all adds | Guessing from dish names | Never claims a dish is safe without data | Such a user cannot order |

The reasons for each are in [docs/DECISIONS.md](docs/DECISIONS.md).

## How it behaves on serverless

On Vercel, our code runs in short-lived instances. There may be several at once and any of them can disappear. So **nothing important lives in memory.**

| Problem | What we do |
|---|---|
| No background job can keep running | Compute order status from `placed_at` when someone asks |
| Instances do not share memory | Keep carts, conversations, rate limits and the list of busy models in Postgres |
| An MCP session could land on another instance | Make the MCP server stateless. Each request carries its token |
| Two instances may place the same order | Lock the user's row, and keep `confirmation_id` unique |
| A function may run for 300 seconds at most | The live tracker closes before that and the browser reconnects |
| Many instances open many connections | At most 5 per instance, through Neon's pooled address |
| Each request makes several database calls | Run the API in the same region as the database (`cle1`, Ohio) |
| The free database sleeps after 5 quiet minutes | It wakes on the next query. That request is a little slower |

### Order status

| Seconds after placing | Status | Can cancel? |
|---|---|---|
| 0 | `PLACED` | Yes |
| 15 | `ACCEPTED` | Yes |
| 40 | `PREPARING` | No |
| 75 | `OUT_FOR_DELIVERY` | No |
| 120 | `DELIVERED` | No |

A cancelled order shows `CANCELLED`. That comes from its `cancelled_at` time.

### When a model is busy

Genie tries six models in order: `gemini-helium`, `gemini-3.8-flash`, `gemini-3-flash-preview`, `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite`, then `gpt-oss-120b` on Groq. A model that stays silent for 6 seconds is skipped. If all the others fail too, it gets one more try of 20 seconds. Failed models rest for 1 to 5 minutes, and that list is kept in Postgres so every instance knows it. If all six fail, it says "busy, try again". The switch never repeats an action, so nothing is added to the cart twice.
