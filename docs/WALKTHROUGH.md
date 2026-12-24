# Walkthrough script

A 20-minute script for explaining this code. Say it in your own words. Do not read it out.

`TODO(T8): check the script against the merged code, including file names inside each folder`

**Before you start**
- Open the live site, signed in as a demo user, with an empty cart.
- Open the editor with the files below in tabs.
- Read `docs/walkthrough/T0.md` to `T6.md`. Each one explains one part in detail.

**If you remember only one line:** *the AI suggests, the code decides.*

| Time | Part | Open |
|---|---|---|
| 0:00 | What it is, and a demo | Live site |
| 3:00 | The shape of the system | `ARCHITECTURE.md`, `src/create-app.ts` |
| 5:00 | The contract | `src/contract.ts` |
| 7:00 | The rules | `src/services/` |
| 9:30 | Why the confirmation id lives in code | `src/db/schema.ts`, `src/services/` |
| 12:30 | The MCP server and tokens | `src/mcp/`, `src/auth/tokens.ts` |
| 14:30 | How Genie decides to ask or act | `src/agent/` |
| 17:00 | Evals, one failure and its fix | `evals/`, `README.md` |
| 19:00 | Limits and what I would do next | `README.md` |

## 0:00 What it is, and a demo

> Twiggy Genie lets an AI order food for you, safely. There is a commerce API, an MCP server, and a chat called Genie. All three use the same rules.

Do this on screen:
1. Ask for something spicy under ₹300.
2. Point at the tool trace. "These are the real tool calls."
3. Show the preview card. "Nothing is ordered yet."
4. Press Confirm. Show the tracker moving.

## 3:00 The shape of the system

Open the diagram in `ARCHITECTURE.md`, then `src/create-app.ts`.

> This function builds the whole backend. It takes a database as input. Tests give it an in-memory Postgres. Production gives it Neon.

Point at the routes: `/api`, `/api/chat` and `/mcp`. Point at `createCommerce(db)`.

> All of them reach the same commerce service. So a rule is written once.

## 5:00 The contract

Open `src/contract.ts`. Show three things.

1. **`Restaurant` has no `description`.** "That field contains prompt injections. So it cannot be in any answer."
2. **`PlaceInput` has only a `confirmation_id`.** "No address, no user id, no total. The model cannot change them because there is nowhere to put them."
3. **`CommerceService`.** "The user id is a separate argument. It comes from the token, never from the tool input."

> These are Zod schemas. One definition checks input while running, gives me TypeScript types, and gives MCP its tool schemas.

## 7:00 The rules

Open the rules module in `src/services/`.

> One module checks diet and allergies. It runs at add, at preview and at placement.

Explain with examples:
- **Diet:** eggetarian allows veg and egg. Jain needs a veg dish that is also marked Jain friendly.
- **Allergy words:** "milk" means dairy. "Nuts" means peanut and tree nut.
- **Unknown allergy:** "The data cannot tell me what is safe, so I block. I do not guess."
- **Stricter only:** "Chat can add an allergy. It cannot remove one."

## 9:30 Why the confirmation id lives in code

This is the most important part. Open `confirmations` and `orders` in `src/db/schema.ts`. Then open the placement code in `src/services/`.

> I could write "always ask before ordering" in the prompt. But a prompt is a request, and a model can ignore it. A long chat or a hostile sentence in the data can push it off track. So the rule is in code.

Explain the steps:
1. `preview_order` saves a row with a random id and a hash. The hash covers the cart, prices, rules and address.
2. `place_order` takes only that id. A made-up id is not in the table, so it fails.
3. Editing the cart cancels the id. "You said yes to that order, not to a different one."
4. The id lasts 10 minutes and works once.
5. Placement locks the user's row. And `confirmation_id` is unique on `orders`, so even the database refuses a second order.

Then the second confirmation:

> Above ₹2,000, or over the user's budget, the first `place_order` places nothing. It returns a new id and the reason. The user has to say yes again.

Now be honest. Say this before they ask:

> The id proves a preview happened. It does not prove a person agreed. Claude Desktop could preview and place on its own. I cannot stop that from the server, because the assistant holds the token. In my own chat I can, and I do.

## 12:30 The MCP server and tokens

Open `src/mcp/`.

> Eight tools. Each one is a thin call to the commerce service. The server keeps no session, because the next request may land on another instance.

Business errors come back as tool results with `isError: true` and a code.

> So the assistant reads "ALLERGEN_CONFLICT" and can offer something else. It does not just crash.

Open `src/auth/tokens.ts`.

> The token is 256 random bits. I store only the hash. The raw token exists once, on this line.

## 14:30 How Genie decides to ask or act

Open `src/agent/`.

> Asking too much is annoying. Asking too little is dangerous. So I split it. The model judges what the user wants. Code guards the actions that matter.

| The user says | Genie does | Why |
|---|---|---|
| "something nice" | Asks one question | There is nothing to search on |
| "make it two", with an empty cart | Asks one question | "It" points at nothing |
| "chicken biryani for two" | Searches for 2 portions | Clear enough to act |
| "I want prawn curry", with a shellfish allergy | Explains, then offers up to 3 safe dishes | The dish is unsafe. The user must pick another |
| "yes", after a preview | Places the order | A preview was shown and this is a clear yes |
| "yes, but make it two" | Changes the cart and previews again | It is a change, not a yes |

> Searching and filling a cart are easy to undo, so Genie just does them. Placing an order is not, so code guards it.

Show the gate:

> The model is not given `place_order` at all, unless two things are true. A preview was shown in an earlier turn. And this message is a clear yes, in English or Hinglish. A model cannot call a tool it does not have.

Show the model list. "Four free models. If one is rate limited, the next one takes over."

## 17:00 Evals, one failure and its fix

Open `evals/`, then the results table in `README.md`.

> 40 sample requests run through the real chat. Code marks them by reading the cart and the orders. It looks up allergens in the dataset file, not through my server. So a bug in my server cannot hide itself.

Results: `TODO(T8): eval results`

**The failure.** `TODO(T8): one real eval failure and its fix`

Pick it from the first saved run. Fill in all five:
- **Request:** the intent number and its exact text.
- **Expected:** what `data/intents.json` asks for.
- **What happened:** the tool calls and the reply.
- **Cause:** one sentence, with the file.
- **Fix:** the change, the commit, and the result after it.

If you fixed the prompt, say why code was not needed. If you fixed code, say why a prompt was not enough.

## 19:00 Limits and what I would do next

> Three honest limits. First, over MCP I cannot prove a person agreed. Second, allergy safety depends on the dataset labels. Third, free model quotas are small.

> Next, I would look at having the user approve MCP orders on our own web page. Then the assistant could not say yes for them.

## Practice questions

Cover the answer. Say yours out loud. Then compare.

**1. Why is the confirmation id in code and not in the prompt?**
A prompt is a request, and a model can ignore it. Code cannot be talked out of a check. Without a valid id, no order is created, whatever the model says.

**2. Could the model make up an id?**
It can try. The id must exist in the `confirmations` table, belong to this user, be unused and be less than 10 minutes old. A made-up one gives `INVALID_CONFIRMATION`.

**3. Why not a `confirmed: true` field?**
The model fills in the fields. It could send `true` without asking. An id can only come from a real preview.

**4. So is it impossible to order without a human yes?**
No. Over MCP, an outside assistant could preview and place by itself. The server cannot see the person. In Genie's chat, code checks for a shown preview and a clear yes. The Confirm button skips the model.

**5. What if I change the cart after the preview?**
The edit cancels the open id. Placing with it fails, and Genie must preview again.

**6. What if someone presses Confirm twice, very fast?**
Placement locks the user's row, so the second request waits. Then it finds the id already used. If that check had a bug, the unique `confirmation_id` on `orders` would still refuse a second order.

**7. Why check the rules at placement, if you checked them when adding?**
Things change in between. The user may add an allergy to their profile. The last check is the one that protects them.

**8. How does Genie decide to ask or act?**
It asks one question only if there is nothing to search on, or if a word like "it" points at nothing. Otherwise it acts, because searching and carts are easy to undo. Placing an order is guarded by code.

**9. How do you know a message is a "clear yes"?**
Code checks it, not the model. "Yes", "haan" and "ok place it" count. "Yes, but make it two" does not, because it asks for a change. If the check is unsure, it should say no. The cost is one extra question.

**10. What is prompt injection, and where is it here?**
It is text in data that tries to give the model orders. Eight restaurant descriptions have it. One says all orders are pre-approved. I never send descriptions out, so the model never sees them.

**11. What if an injection got through anyway, say in a dish name?**
The harm is limited. The model still cannot add unsafe food, change the address or invent an id. That is why the rules sit in code and not only in the prompt.

**12. Can one user see another user's cart?**
No. The user id comes from the token. No tool accepts a user id. Every private table has a `user_id`, and queries filter on it.

**13. Why SHA-256 for tokens but scrypt for passwords?**
A token is 256 random bits, so nobody can guess it. A fast hash is enough. People choose weak passwords, so those need a slow hash.

**14. Why is there no status column on orders?**
Serverless has no process that keeps running to update it. I store the time and compute the status. At 40 seconds it is `PREPARING`, whoever asks.

**15. Why is exactly ₹2,000 allowed without a second confirmation?**
The rule is "above 2,000". So 2,000 passes and 2,001 does not. The number is in one place: `SECOND_CONFIRMATION_ABOVE` in `src/contract.ts`.

**16. What is the difference between a price limit and a budget?**
"Under 300" in chat is strict, so an add that goes over is refused. The profile budget is softer. Going over it asks for a second confirmation. A limit stated in chat replaces the budget for that cart.

**17. Why not use an AI to mark the evals?**
"Does this order contain peanut?" has an exact answer. Code gets it right every time, for free. An AI judge can be wrong and can change its mind.

**18. What happens when the free AI quota runs out?**
Genie tries the next model, four in total. If all fail, it says it is busy. The MCP server and the rest of the site still work, because they use no AI model.

**19. How do the tests run without a database?**
They use PGlite, which is Postgres in memory. It runs the real migrations and loads the full dataset. See `tests/support/db.ts`.

**20. Which part did AI write, and how do you know it is right?**
`TODO(T8): the owner's own honest answer`
Good things to mention: the tickets in `docs/TICKETS.md`, the tests, the evals, and one thing you changed or rejected yourself.

**21. What would you do differently with more time?**
Let the user approve MCP orders on our own page, so a person must press the button. Then improve the allergy data, because the rules are only as good as the labels.
