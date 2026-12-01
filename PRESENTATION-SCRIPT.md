# Models & Minis — Presentation Script (Tue Dec 1, 7–8 min, 3 presenters)

> Word-for-word speaking script. **Bold** = who speaks. `[ACTION]` = what to click.
> Presenters: **P1, P2, P3** — everyone must speak (graded individually).
> Swap names/orders however the group prefers.
> Timing plan: P1 opens (0:00–1:10), P2 takes the middle (1:10–4:40),
> P3 closes (4:40–7:40).

---

## PRE-FLIGHT (do at the desk, 5 min before)

- [ ] Classroom computer: open **https://site.msuscb.duckdns.org** — catalog loads?
- [ ] Second tab: **https://webhook.site** — copy the unique URL (paste into the snippet at Step 7)
- [ ] Third tab: browser console (F12) on the site tab
- [ ] Backup tab: screenshots folder (catalog, admin queue, signed delivery) — only if live fails
- [ ] Everybody knows their step number; P2/P3 keep this doc open on a phone

---

## STEP 0 — Opening & architecture (0:00–0:40) — **P1**

> "Hi, we're [Group Name], and this is **Models & Minis** — an e-commerce marketplace for the miniature and hobby community: painted minis, Gundam kits, terrain, dice, paints.
>
> The stack: a **SvelteKit** frontend, an **Express + MongoDB** API, behind **Caddy** for HTTPS. And what you're seeing right now is not localhost — this is our **production deployment** at site.msuscb.duckdns.org. Every push to our Sprint-5 branch runs a **75-check test suite on GitHub Actions**, and only when it's green does it auto-deploy here. That's continuous deployment, live."

`[ACTION: P1 scrolls the homepage — show the themed catalog]`

> "Everything you'll see today — sellers, orders, refunds — is real seeded data in our production database."

---

## STEP 1 — Browse as guest (0:40–1:10) — **P1**

`[ACTION: catalog page, scroll, open one listing with a photo]`

> "Guests can browse the full catalog, search, and filter by theme. Every listing supports **product images** — one of our Sprint 4 requirements — served from a CDN."

`[ACTION: search "gundam" — results filter live]`

> "Search is a MongoDB text index across name and description."

`[HANDOFF: P1 stays at the machine, P2 takes over narration]`

---

## STEP 2 — Register new seller (1:10–1:50) — **P2**

> "Thanks. Now the seller side. First, registration — and notice our moderation model."

`[ACTION: Logout → Register. Role: **Seller**, username "protopaint", email: proto.demo@marketplace.test, password: demo1234]`

> "New accounts don't get access immediately — they're created **Pending**, and an admin has to approve them. That's our anti-spam gate: banned or unapproved users can't log in at all."

`[ACTION: try to log in as protopaint → show it's rejected/pending]`

> "See — locked out until approved. Which brings us to admin."

---

## STEP 3 — Admin approves + admin features (1:50–2:50) — **P2**

`[ACTION: Login admin@marketplace.test / admin1234]`

> "As admin, I see the whole platform: account queue, listings queue, refunds, and site stats."

`[ACTION: approve "protopaint" in the temp/pending accounts page]`

> "protopaint is now Active."

`[ACTION: Listings queue — show the 2 Pending listings, approve "Print-on-Demand Hero"]`

> "Listings also pass through admin approval before going public. And this refund tab — P3 will come back to it at the end for a dispute that's waiting on an admin ruling."

---

## STEP 4 — New seller creates a listing (2:50–3:40) — **P2**

`[ACTION: Logout → Login protopaint / demo1234 → Create Listing]`

> "Now I'm the new seller. Creating a listing: name, price, stock, theme, description…"

`[ACTION: fill: "Pro Painted Terminator Squad", price 60, stock 4, theme wargaming — then upload image]`

> "…and an image upload. Behind the scenes that's validated — MIME type, 5-megabyte cap, sanitized filename — and stored on our file CDN."

`[ACTION: submit → listing appears Pending]`

> "It's Pending until an admin approves it — the same moderation flow. While that happens, let's spend some money."

---

## STEP 5 — Buyer purchases (3:40–4:40) — **P2**

`[ACTION: Logout → Login buyer2@marketplace.test / buyer1234 (alex)]`

> "This is Alex, a returning buyer. Her cart is already loaded — two paint sets and a copper dice set."

`[ACTION: Cart → show total $75.00 → Checkout]`

> "Checkout runs atomically: stock is validated and decremented, seller earnings credited, cart cleared, order created — and two things fire: the buyer gets a **notification**…"

`[ACTION: show notification bell]`

> "…and — if the seller has registered one — a **signed webhook** out to their warehouse system. More on that in a second."

`[HANDOFF: P3 takes over]`

---

## STEP 6 — Buyer requests a refund (4:40–5:20) — **P3**

> "Alex also had a problem with an earlier purchase — the figure arrived damaged. She opens a return within the 7-day window."

`[ACTION: Buyer Orders → the delivered "Nendoroid-Style Chibi Set" → Request Return → reason: "Arrived with a cracked base" → submit]`

> "Her refund history here is important: you can see a previously **Denied** request — returns aren't rubber-stamped; sellers can refuse with a reason. That's one of the four possible refund states: Pending, Approved, Denied, and Escalated-to-Admin. Our test buyer covers all four."

---

## STEP 7 — Seller handles refund + WEBHOOKS (5:20–6:30) — **P3** ⭐

`[ACTION: Logout → Login seller2@marketplace.test / seller1234 (retroelectronics) → orders/refunds page]`

> "Seller's turn. I see orders containing my items, my earnings, and now a new return request. I can **accept** it —"

`[ACTION: Accept the return]`

> "— which notifies the buyer instantly. And that new order Alex just placed? This is our headline Sprint 5 feature: **warehouse webhooks**."

`[ACTION: F12 console on this tab — paste the prepared snippet with the webhook.site URL, run it]`

> "I register a webhook endpoint — the marketplace generates a **shared secret**, shown exactly once. Now a test delivery:"

`[ACTION: the snippet fires POST /test → switch to webhook.site tab]`

> "And there it is — a POST landing at the warehouse, with three headers: event type, timestamp, and an **HMAC-SHA256 signature** computed from that secret. The warehouse recomputes the hash to prove the request genuinely came from the marketplace — no forged orders. It's the same pattern Stripe uses.
>
> And it works **both directions**: the warehouse can call *us* — signed the same way — to bulk-update stock when it ships or receives inventory, and to mark orders shipped. Seller-scoped, replay-protected, timing-safe."

`[FALLBACK: if the delivery is slow, show the pre-captured screenshot of a signed delivery]`

---

## STEP 8 — Admin finale (6:30–7:10) — **P1**

`[ACTION: Login admin → refunds tab → the NeedsAdmin request]`

> "One last stop — back to me. When a seller and buyer disagree, it escalates to admin. Here's one waiting: buyer says the paints arrived dried out, seller disputes. I'll rule —"

`[ACTION: resolve the NeedsAdmin refund (deny with reason / approve)]`

> "— decided, buyer notified, audit trail kept. Admin also sees every account — including ones we've banned for moderation — and live site stats."

---

## STEP 9 — Closing (7:10–7:40) — **P3**

> "To wrap up — what we built beyond the MVP:
> - **Two-directional, HMAC-signed warehouse webhooks** with replay protection
> - **Input validation on every endpoint** and rate limiting on auth
> - **Real-time notifications** for orders, returns, and decisions
> - **CI with a 75-check end-to-end suite**, and continuous deployment — this demo ran entirely from production.
>
> Everything you saw is live right now at **site.msuscb.duckdns.org**. Thank you — happy to take questions."

---

## SPEAKER LOAD

| Presenter | Steps | Time | Content |
|---|---|---|---|
| **P1** | 0, 1, 8 | ~1:40 | Opening, CD pitch, browse, admin finale |
| **P2** | 2, 3, 4, 5 | ~3:30 | Register → admin → listing → purchase |
| **P3** | 6, 7, 9 | ~3:00 | Refund, **webhooks**, closing |

*(P1 also drives the machine the whole time — narrating while clicking counts as speaking.)*

## EMERGENCY BOX

| Problem | Do this |
|---|---|
| Site won't load on classroom PC | Switch to laptop; if network blocked, phone hotspot |
| Webhook delivery doesn't arrive | Show pre-captured screenshot; keep talking |
| Login rejects admin/seller | Passwords are in this doc; if account locked, use seller3@marketplace.test / seller1234 |
| Alex's cart missing | Add items manually: search "paint set" + "dice" — 30 seconds |
| Refund window error | Use the OTHER delivered order (or sam's account, buyer3@ / buyer1234) |
| Running long | Skip Step 1 browsing entirely; compress Step 2 (register→approve in one pass) |

## TIMING BUDGET

| Step | Cum. | Who |
|---|---|---|
| 0 Opening/CD | 0:40 | P1 |
| 1 Browse | 1:10 | P1 |
| 2 Register | 1:50 | P2 |
| 3 Admin | 2:50 | P2 |
| 4 New listing | 3:40 | P2 |
| 5 Purchase | 4:40 | P2 |
| 6 Refund | 5:20 | P3 |
| 7 Seller+webhooks | 6:30 | P3 |
| 8 Admin finale | 7:10 | P1 |
| 9 Close | 7:40 | P3 |
