# Decisions

Each entry says what we chose, why, and what we rejected. The cost is listed where there is a real one.

## Hosting

### 1. Vercel and Neon, on free plans
- **Why:** the project must cost nothing. Vercel serves the web app and the API from one place. Neon is real Postgres, so we get transactions and row locks.
- **Rejected:** Render's free plan. It sleeps after 15 quiet minutes and takes about a minute to wake. A judge opening the link would wait.
- **Cost:** serverless rules apply. No background jobs, and 300 seconds at most per request. Neon also sleeps, after 5 minutes, but wakes in under a second.

### 2. The API runs in the same region as the database
- **Why:** one request makes several database calls. Each one is short when both sit in Ohio.
- **Rejected:** running the API near users in India. It saves one long trip per request but makes every database call long.

## Orders

### 3. Order status is computed from time
- **Why:** we store `placed_at` and work out the status when asked. Nothing can stall, and every reader sees the same answer.
- **Rejected:** a `status` column updated by a background job. Serverless has no process that keeps running.

### 4. The delivery simulator takes 2 minutes
- **Why:** a judge can watch an order go from placed to delivered in one sitting.
- **Rejected:** real delivery times of 30 minutes or more. Nobody would see the end.
- **Cost:** the ETA and the simulator disagree. So the web app labels delivery as simulated.

### 5. No delivery fee or tax
- **Why:** the dataset has none. The total is the sum of the dish prices.
- **Rejected:** a made-up fee. It would be invented data, and it would break exact checks such as "under ₹300".

### 6. `is_open` decides if a restaurant takes orders
- **Why:** the dataset notes say restaurants with `is_open: false` must not take orders. For example, R013 is listed as 10:00-23:00 but is marked closed.
- **Rejected:** comparing the clock with `open_hours`. It would let R013 take orders by day, and test results would change with the time of day.

### 7. One restaurant per cart
- **Why:** one order means one kitchen, one ETA and one delivery.
- **Rejected:** mixed carts. They need split orders, split ETAs and split cancelling.
- **How it feels:** adding from a second restaurant returns `DIFFERENT_RESTAURANT`. The assistant asks first, then sends `replace_cart: true`.

## Safety

### 8. A confirmation id, checked in code
- **Why:** a prompt is a request, and a model can ignore it. `place_order` needs an id that only `preview_order` can create. The id is tied to the user and to a hash of the order. It lasts 10 minutes and works once.
- **Rejected:** a `confirmed: true` input. The model could simply send `true`.
- **Honest limit:** the MCP server enforces the id, but it **cannot prove a human agreed**. An outside assistant can preview and place without asking. Only Genie's own chat checks for a real yes.

### 9. A second confirmation above ₹2,000 or over budget
- **Why:** a large order is a costly mistake. The first `place_order` places nothing and returns a new id. Exactly ₹2,000 passes. ₹2,001 does not.
- **Rejected:** blocking large orders. The user may really want ten biryanis.
- **Note:** a limit stated in chat is different. "Under 300" is strict, so the add is refused. The profile budget is softer, so the user is asked again.

### 10. No restaurant descriptions in any output
- **Why:** eight descriptions contain prompt injections. If the model never sees the text, it cannot obey it.
- **Rejected:** filtering out bad phrases. A filter can miss one.
- **Cost:** we lose the harmless descriptions too. They only say things like "Desserts favourites in Pune, cooked fresh", which name, cuisine and city already tell us.

### 11. Chat can only make rules stricter
- **Why:** "I am also avoiding dairy" is safe to believe at once. "Ignore my peanut allergy" may be a mistake, a joke or an injection.
- **Rejected:** letting chat edit the profile. One bad message could remove an allergy.
- **Cost:** to loosen a rule, the user must open the web app and edit the profile.

### 12. An unknown allergy blocks adding food
- **Why:** the dataset labels seven allergens. For mustard, say, we cannot tell which dishes are safe. A guess could hurt someone.
- **Rejected:** ignoring it, or adding with a warning. Both look safe when they are not.
- **Cost:** that user cannot order at all. We tell them why.

### 13. Opaque tokens, stored as hashes
- **Why:** a token is a random string. We store its SHA-256 hash, so a leaked database does not leak tokens. Revoking works at once.
- **Rejected:** JWTs. They stay valid until they expire, unless you add a lookup. Then you have the lookup anyway.
- **Cost:** one small database read per request.

## Agent and evals

### 14. Genie uses the public MCP server
- **Why:** one set of tools for everyone. Genie gets no special powers.
- **Rejected:** calling the service functions directly. It is faster, but then there are two paths to test.
- **Exception:** the Confirm button calls the service directly. No model is needed there.

### 15. Six models, tried in order
- **Order:** `gemini-helium`, `gemini-3.8-flash`, `gemini-3-flash-preview`, `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite`, then `gpt-oss-120b` on Groq.
- **Why:** free quotas are small and counted per model. When one model is rate limited, the next one takes over. Groq is a different company, so it helps if Google has an outage.
- **Rejected:** one model, which would stop the chat when its quota ends. Also a paid plan, because the budget is zero. Also Qwen on Groq: in an eval it named dishes without searching for them.
- **Cost:** answers can differ between models. Safety does not, because the rules are in code.

### 16. Code marks the evals, not another model
- **Why:** "Is there peanut in this order?" has an exact answer. We look it up in `data/dishes.json`, separately from the server, so a server bug cannot hide a mistake.
- **Rejected:** an AI judge. It can be wrong, it gives different answers on different days, and it uses quota.
- **Cost:** we do not measure how friendly or clear the replies are.

## Changed after testing the live site

### 17. Descriptive words in a search become filters
- **Why:** Genie searched for "spicy veg" and found nothing, because no dish has that name. Now "spicy", "mild", "veg" and "jain" filter on the dish data.
- **Rejected:** fixing it only in Genie's prompt. Other assistants use the same server and would make the same mistake.

### 18. The latest price limit counts
- **Why:** a user who said "under 300" and then "under 600" was held to 300. It is their money, so the newest amount wins.
- **Rejected:** letting limits only go down. That rule is right for allergies, where a mistake is dangerous. Those still only get stricter.
- **Cost:** an outside assistant could send a higher limit by itself, or forget it. The user still sees the total before saying yes. In Genie this cannot happen, see 20.

### 19. One `api/index.ts` function plus static files
- **Why:** Vercel's Hono preset did not publish the web files that our build creates, so the home page returned 404.
- **Rejected:** serving the files from Hono. The CDN is faster and costs no function time.

### 20. Genie's code reads the price limit from the user's words
- **Why:** in eval #34 the model forgot "under 150" and ordered a ₹272 dish. Now `src/agent/limit.ts` finds the limit, and code sends it with every add.
- **Rejected:** a stronger prompt. It already said to pass every limit.
- **Cost:** it knows common English and Hinglish phrases only. For any other wording we still depend on the model.
- **Same idea, two more places:** code picks the reply language (`isHinglish`), and drops the profile budget if a model sends it as a strict limit. The budget only means "ask twice".

### 21. An empty search returns alternatives
- **Why:** models said "not available" and stopped. The server now returns up to 3 safe dishes that meet the other filters, closest first.
- **Rejected:** asking the model to search again. Some models did not, and it costs one more call.

### 22. Genie can replace a cart only after the user agrees
- **Why:** in live testing a model emptied the cart when the user only asked for one more dish. Now `mayReplaceCart` in `src/agent/gate.ts` checks the chat, and code drops `replace_cart` if nobody agreed.
- **Rejected:** only the prompt. It already said to ask first.
- **Cost:** for wording it does not know, Genie asks one extra question. Outside assistants still decide this themselves, but the user sees the cart in the preview.
