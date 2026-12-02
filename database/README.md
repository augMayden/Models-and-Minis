# Models and Minis — Database API

MongoDB + Express + Mongoose API implementing the marketplace class diagram
(`User` → `Seller` / `Admin` / `Buyer`, plus `Listing`, `Cart`/`CartItem`,
`Order`/`OrderItem`, `Payment`, `RefundRequest`, `Notification`,
`WarehouseWebhook`).

**Sprint 5 additions:** seller warehouse **webhooks** (outbound event
deliveries + inbound stock/shipment reporting, HMAC-SHA256 signed),
systematic **input validation on every endpoint**, and **rate limiting**
on auth + inbound webhook routes.

> **Documentation** — [`API.md`](./API.md) (full endpoint reference) · [`openapi.yaml`](./openapi.yaml) (OpenAPI 3.0, import into Postman/Insomnia/Swagger UI).

## Layout
```
database/
├─ docker-compose.yml        # MongoDB 7 + Mongo Express (browser UI :8082)
├─ .env.example              # compose secrets → copy to .env
├─ .gitignore
├─ LICENSE
├─ README.md                 # this file
├─ API.md                    # full endpoint reference
├─ openapi.yaml              # OpenAPI 3.0 spec
└─ api/
   ├─ .env.example           # API config → copy to .env
   ├─ package.json
   ├─ package-lock.json
   ├─ scripts/seed.js        # idempotent seeder (--reset to wipe)
   ├─ scripts/smoke.js       # end-to-end API test (75 checks)
   └─ src/
      ├─ server.js
      ├─ config/db.js
      ├─ lib/webhooks.js     # HMAC signing, delivery, event firing
      ├─ middleware/auth.js  # JWT + role guard
      ├─ middleware/rateLimit.js  # fixed-window limiter (429s)
      ├─ models/             # Mongoose schemas (incl. WarehouseWebhook)
      └─ routes/             # auth, users, listings, cart, orders,
                             # notifications, admin, webhooks
```

## Build from scratch

**Prerequisites:** [Node.js](https://nodejs.org/) 18+ and npm, [Docker](https://docs.docker.com/get-docker/) with Compose.

```bash
# 1. clone + enter
git clone <repo-url> marketplace
cd marketplace

# 2. create env files from the examples
cp .env.example .env                 # compose (Mongo root user/pw)
cp api/.env.example api/.env         # API (MONGO_URI, JWT_SECRET)
#    edit api/.env and set a real JWT_SECRET, e.g.:
#    openssl rand -hex 32

# 3. start the database (MongoDB + Mongo Express)
docker compose up -d

# 4. install API deps, seed, run
cd api
npm install
npm run seed                         # idempotent demo data
npm start                            # http://127.0.0.1:4000
```

Then open the API at `http://127.0.0.1:4000/health` and the DB browser at `http://127.0.0.1:8082`.

Verify the API end-to-end (server must be running):
```bash
cd api && npm run smoke              # 75 checks (incl. webhook + validation suites)
```

> **Ports used:** API `4000`, MongoDB `127.0.0.1:27017`, Mongo Express `8082`.
> Change them in `api/.env` (`PORT`) and `docker-compose.yml` if they collide.

> **Docker permission note:** if `docker` fails with permission errors, your shell lacks the `docker` group (common in long-lived shells — a fresh login fixes it). Workaround: prefix commands with `sudo`, or run through a fresh login.

## Seeding
Two commands:
| command | behavior |
|---------|----------|
| `npm run seed` | **Idempotent.** Ensures demo users/listings/orders exist. Re-running is safe: upserts users (by email) and listings (by seller+name), skips orders/carts/refunds/notifications if already present. Run this whenever the DB is empty or partially populated — no data loss. |
| `npm run seed:reset` | **Destructive.** Drops the whole database, then seeds fresh. Use when you want a clean slate. |

Content seeded (demo-ready — meets the Project Demo notes bar):
- **10 sellers**, each with themed products (painted minis, Gundam kits,
  terrain, paints, dice, 3D-printed, military models, anime figures) —
  38 listings including Pending (awaiting admin approval) and Removed states
- **4 buyers**, all with purchase history; `buyer2` also has a ready demo cart
- **6+ orders** built through the real cart→checkout flow across all
  fulfillment states (Open / Processing / Shipped / Delivered / Cancelled)
  with backdated timestamps and tracking numbers
- **Refund requests in all 4 states** (Pending, Approved, Denied,
  NeedsAdmin) anchored to delivered in-window orders
- 2 inactive demo **webhook registrations** (safe: seeded `active: false`,
  so live events never fire at a dead URL)

On every pass the seeder also *converges* partially-populated databases:
`ensureBuyerHasOrder` / `ensureRefundInState` top up missing purchase
history and missing refund states without touching existing data.

> The seeder also works as a recovery script: if the DB is wiped (e.g. volume loss), `npm run seed` rebuilds a usable demo dataset in one step.
>

## Demo accounts
| role    | email                     | password   | notes |
|---------|---------------------------|------------|-------|
| Admin   | admin@marketplace.test    | admin1234  | demo approvals + NeedsAdmin refund ruling |
| Seller  | seller@marketplace.test   | seller1234 | pixelparlor — painted minis |
| Seller  | seller2@marketplace.test  | seller1234 | retroelectronics — kits & trains |
| Seller  | seller3@marketplace.test  | seller1234 | craftcorner — terrain & paints |
| Seller  | seller4@marketplace.test  | seller1234 | miniforge — 3D-printed |
| Seller  | seller5…seller10@…        | seller1234 | paints / dice / dioramas / mats / military / figures |
| Buyer   | buyer@marketplace.test    | buyer1234  | victor |
| Buyer   | buyer2@marketplace.test   | buyer1234  | alex — refunds (Approved+Denied) + ready demo cart |
| Buyer   | buyer3@marketplace.test   | buyer1234  | sam — NeedsAdmin refund |
| Buyer   | buyer4@marketplace.test   | buyer1234  | jordan |

## Endpoints
**Auth**
- `POST /api/auth/register` `{ role: Buyer|Seller, username, email, password }`
- `POST /api/auth/login` `{ identifier, password }` → `{ token, user }`
- `POST /api/auth/forgot-password` `{ email }`

**Users**
- `GET /api/users/me` · `PATCH /api/users/me` · `GET /api/users/:id`

**Listings**
- `GET /api/listings?q=&theme=&status=&min=&max=&page=&limit=` (public)
- `GET /api/listings/:id` (public)
- `POST /api/listings` (Seller)
- `PATCH /api/listings/:id` (Seller owner / Admin)
- `DELETE /api/listings/:id` (Seller owner / Admin — soft delete → status `Removed`)

**Cart** (Buyer)
- `GET /api/cart` · `POST /api/cart/items` `{ listingId, quantity }`
- `DELETE /api/cart/items/:cartItemId` · `DELETE /api/cart`

**Notifications** (authenticated — always scoped to the caller)
- `GET /api/notifications` — own notifications, newest first (limit 100) + `unreadCount`
- `GET /api/notifications?unread=true` — unread only
- `PATCH /api/notifications/:id/read` — mark one read (404 if not yours)
- `PATCH /api/notifications/read-all` — mark all read → `{ modified }`

**Orders**
- `POST /api/orders/checkout` (Buyer) — fires `order.placed` webhooks
- `GET /api/orders` · `GET /api/orders/:id`
- `PATCH /api/orders/:id` `{ fulfillmentState, shippingInfo }` (Seller/Admin) —
  fires `order.fulfilled` webhooks on Shipped/Delivered/Cancelled
- `POST /api/orders/:id/items/:itemId/return` (Buyer) — fires `refund.requested`
- `GET /api/orders/returns` · `POST /api/orders/refunds/:refundId/{accept|escalate}`

**Admin**
- `GET /api/admin/overview` · `GET /api/admin/accounts`
- `POST /api/admin/accounts/:id/{approve|deny|ban}`
- `GET /api/admin/listings?status=` · `POST /api/admin/listings/:id/approve`

**Webhooks** (Sprint 5 — full reference in [`API.md`](./API.md#webhooks--apiwebhooks))
- Management 🔒 Seller, private per seller: `POST /api/webhooks` (returns
  secret **once**) · `GET /api/webhooks` · `PATCH /api/webhooks/:id` ·
  `DELETE /api/webhooks/:id` · `POST /api/webhooks/:id/test`
- Outbound events (marketplace → warehouse): `order.placed`, `order.fulfilled`,
  `refund.requested` — signed with `X-Mm-Event` / `X-Mm-Timestamp` /
  `X-Mm-Signature` headers, 5s timeout, best-effort (never fails the
  triggering request), payload filtered to the receiving seller's items
- Inbound (warehouse → marketplace) 🔒 HMAC-signed, no JWT:
  `POST /api/webhooks/inbound/stock` (bulk stock updates, seller-scoped) ·
  `POST /api/webhooks/inbound/shipment` (Shipped/Delivered transitions;
  403 if the order has none of this seller's items, 409 on invalid
  state transitions)

### Input validation & rate limiting (Sprint 5)
- Every mutating endpoint validates input **before** acting: field
  allowlists, type/format/length checks, ObjectId format guards
  (malformed ids → `400`, not CastError `500`), enum checks.
- Registration: email format, username 3-30 chars, password 8-128.
  `PATCH /users/me` rejects unknown/protected fields (e.g. `role`,
  `passwordHash`).
- Auth surface rate-limited **20 req/min/IP** → `429` + `Retry-After`;
  inbound webhook endpoints 60 req/min/IP. In-memory fixed-window
  limiter (`src/middleware/rateLimit.js`), no external dependencies.

## Model → diagram mapping
- `User` (base, Mongo discriminator `role`) with methods `login`, `updateProfile`, `resetPassword`.
- `Seller` → `createListing`, `editListing`, `removeListing`, `viewOrders`.
- `Admin` → `approveAccount`, `denyAccount`, `banAccount`, `approveListing`, `removeListing`, `editListing`, `viewAccounts`, `viewSiteOverview`.
- `Buyer` → `addToCart`, `removeFromCart`, `checkout`, `compareListings`, `viewOrders`, `requestRefund`.
- `Listing.isAvailable()`, `Cart.calculateTotal()`, `CartItem` (lineTotal virtual),
  `Order`/`OrderItem`, `Payment.charge()` (gateway stub), `RefundRequest.approve()/deny()`.
- `Notification` — collection (not embedded on `User`): polymorphic
  `recipient`/`recipientModel` (`User|Buyer|Seller|Admin`), `type`, `message`,
  indexed `read` flag, timestamps. Written by checkout, refund decisions, and
  return requests; read via `/api/notifications` (see Endpoints above).
- `WarehouseWebhook` (Sprint 5) — seller-scoped webhook registrations:
  `seller`, `name`, `url`, `events[]` (enum), `secret` (server-generated,
  `select: false`, shown exactly once at creation), `active`, plus
  `lastStatus`/`lastAttemptAt` delivery diagnostics.
- `lib/webhooks.js` — HMAC-SHA256 signing over `${timestamp}.${rawBody}`,
  delivery with 5s abort timeout, per-seller payload filtering,
  `fireOrderEvent` / `fireRefundEvent` emitters (call-and-forget from
  routes), timing-safe `verifySignature` with 5-minute replay window
  for inbound deliveries.

