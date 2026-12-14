# Smart-Mart API

The Express service exposes customer and delivery-partner auth, customer home/catalogue/review,
cart, checkout, and Razorpay payment APIs. MongoDB stores auth, catalogue, review, wishlist,
saved-address, cart, and order data. User passwords use Argon2id; refresh tokens are kept only as
hashes and are rotated on every refresh.

## Local setup

1. Start a MongoDB replica set. The signup flows use transactions, so a standalone `mongod` is
   not sufficient. For a local Docker-based development database:

   ```sh
   docker run --name smartmart-mongo -d -p 27017:27017 mongo:7 \
     mongod --replSet rs0 --bind_ip_all
   docker exec smartmart-mongo mongosh --quiet --eval \
     "rs.initiate({_id:'rs0',members:[{_id:0,host:'localhost:27017'}]})"
   ```

   If the container already exists, start it with `docker start smartmart-mongo` instead.
2. Copy `.env.example` to `.env`.
3. Generate three independent secrets and place them in `JWT_ACCESS_SECRET`,
   `JWT_REFRESH_SECRET`, and `ARGON2_PEPPER`:

   ```sh
   openssl rand -hex 32
   ```

4. Configure `MONGODB_URI` and `MONGODB_DB_NAME`.
5. Install and start the API:

   ```sh
   npm install
   npm start
   ```

Development OTP requests include `devOtp` in their response, matching the current signup screen.
Production responses never include the OTP and require `MSG91_AUTH_KEY` and `MSG91_SENDER_ID`
to be configured for SMS delivery. Do not use development mode or the `devOtp` response in a
production deployment.

Razorpay credentials are optional for auth and COD checkout. If supplied, both must be test-mode
credentials. Online checkout and verification return `503` when they are not configured.

## Authentication routes

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/api/v1/auth/login` | Sign in by email or 10-digit phone and password |
| `POST` | `/api/v1/auth/refresh` | Rotate the HttpOnly refresh-token cookie |
| `POST` | `/api/v1/auth/logout` | Revoke the current refresh session |
| `GET` | `/api/v1/auth/me` | Read the authenticated account |
| `PATCH` | `/api/v1/auth/me` | Update name/email or change phone with a verified phone token |
| `DELETE` | `/api/v1/auth/me` | Close a customer account after password confirmation |
| `POST` | `/api/v1/auth/register/request-otp` | Start customer phone verification |
| `POST` | `/api/v1/auth/register/verify-otp` | Verify OTP and receive a short-lived registration token |
| `POST` | `/api/v1/auth/register` | Create a customer account from a verified registration token |
| `POST` | `/api/v1/auth/apply/rider` | Create a delivery-partner application in pending status |

Customer registration is a three-step OTP flow. Rider applications are deliberately created with
both the user and delivery-partner status set to `pending`; no rider session is issued until an
administrator approves the application. This server does not yet include an admin approval API.

Protected routes use `Authorization: Bearer <accessToken>`. The refresh token is an HttpOnly,
SameSite=Strict cookie. Access tokens expire after 15 minutes by default; refresh tokens expire
after 7 days by default. Set `NODE_ENV=production` behind HTTPS so the refresh cookie is marked
Secure.

## Customer catalogue and home APIs

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/v1/stores?page=1&limit=10` | Approved stores, ordered by rating |
| `GET` | `/api/v1/products?page=1&limit=12` | Products from approved, open stores, with live stock |
| `GET` | `/api/v1/products?q=apple&aisleKey=fruits` | Search and aisle filter; `aisleKey` accepts the app's nine aisle keys |
| `GET` | `/api/v1/products/:id` | Active product details, category/store, price, and live inventory |
| `GET` | `/api/v1/products/:id/reviews?page=1&limit=10` | Public visible reviews and rating summary |
| `GET` | `/api/v1/stores/:id/reviews?page=1&limit=10` | Public reviews from rated, delivered orders |
| `GET` | `/api/v1/stores/:id/categories` | Active store/global categories grouped by aisle |
| `GET` | `/api/v1/wishlist` | Signed-in customer's saved products with live availability (up to 200) |
| `POST` | `/api/v1/wishlist/:productId` | Save an active product from an approved store |
| `DELETE` | `/api/v1/wishlist/:productId` | Remove an owned saved product |
| `GET` | `/api/v1/addresses` | The signed-in customer's saved addresses |
| `PATCH` | `/api/v1/addresses/:id` | Select an owned address as default with `{ "isDefault": true }` |
| `GET` | `/api/v1/orders?page=1&limit=20&status=placed,delivered` | Paginated order history; optional comma-separated status filter |
| `GET` | `/api/v1/orders/:id` | Full details, payment, address, rating, cancellation, and status history for an owned order |
| `GET` | `/api/v1/orders/:id/track` | Current order status, store/drop location, and recorded status history |
| `POST` | `/api/v1/orders/:id/cancel` | Cancel a placed COD order or an unpaid online order after provider reconciliation |
| `POST` | `/api/v1/orders/:id/rating` | Rate an owned delivered order's store once, within 14 days |
| `GET` | `/api/v1/orders/:id/reorder-preview` | Delivered order lines checked against today's catalogue and stock |

Catalogue and store browsing/reviews are public. Wishlist, address, and order routes require a
customer access token; delivery accounts cannot read customer data. Wishlist reads and writes,
order reads/ratings/cancellations, and address changes always scope by the authenticated customer. Reorder
previews are read-only, only accept delivered orders, and report current prices and available
quantities rather than trusting the original order's prices.

Order cancellation is restricted to orders still in `placed` status. COD cancellation restores
committed stock transactionally; unpaid online cancellation checks provider state and releases
reserved stock. Paid orders cannot be cancelled because refunds are not implemented. Status history
records placement and cancellation; vendor/delivery status transitions and live rider tracking are
not implemented by this service.

## Notifications

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/v1/notifications?page=1&limit=20&unreadOnly=true` | Read the authenticated user's paginated inbox |
| `GET` | `/api/v1/notifications/unread-count` | Count unread notifications for the authenticated user |
| `PATCH` | `/api/v1/notifications/:id/read` | Mark one owned notification as read |
| `POST` | `/api/v1/notifications/read-all` | Mark all of the authenticated user's notifications as read |
| `DELETE` | `/api/v1/notifications/:id` | Delete one owned notification |
| `DELETE` | `/api/v1/notifications` | Clear the authenticated user's inbox |
| `GET` | `/api/v1/notifications/preferences` | Read notification channel/category preferences |
| `PATCH` | `/api/v1/notifications/preferences` | Update one or more boolean preferences |

Notification data and preferences are scoped to the authenticated customer or delivery account.
Inbox pagination returns `{ data, meta: { total, page, limit, pages } }`; `limit` is capped at
100. Preferences default to enabled and partial updates accept `push`, `email`, `sms`,
`orderUpdates`, and `offers`. The service currently creates in-app notices for order placement and
cancellation and retains them for 90 days. It does not send push, email, or SMS; device-token
registration and notification delivery providers are not implemented here. Vendor accounts are
not supported by this server's authentication model.

Product details and reviews are public but only for active products from approved stores. Hidden
reviews are excluded; public rows expose a masked display name and review content, never customer
IDs. Store reviews come from customer ratings on delivered orders; review names are masked and
the list is paginated. Store ratings update the store's aggregate and cannot be changed after
submission. Rider ratings are rejected because this service has no delivery assignment model.
Product review writes/moderation are not implemented here.

These home/catalogue APIs do not expose catalogue management or address creation/edit/deletion;
stores, products, inventory, and saved addresses must be populated by a separate management flow.
The cart/checkout routes below create marketplace orders. Product reviews remain read-only.
Wishlists preserve saved name/image snapshots for deleted products and otherwise show current
product/store/stock data. An empty collection returns an honest empty result, not sample/fabricated
content. Product stock is read from `inventory` as `max(0, stock - reserved)`. Prices and MRP are
integer paise. Store distance is `null` because the current home screen does not send a customer
location.

The mobile app's API client still defaults to a different fixed host. Changing the global base URL
will also redirect unsupported API domains, so configure it only when those routes are available
or deliberately routed.

## Cart, checkout, and payments

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/v1/cart?vendorId=:id` | Read the active cart or a selected parked cart |
| `POST` | `/api/v1/cart/items` | Add a live, in-stock product to a store cart |
| `PATCH` | `/api/v1/cart/items/:productId` | Set an item quantity |
| `DELETE` | `/api/v1/cart/items/:productId` | Remove a cart item |
| `DELETE` | `/api/v1/cart` | Clear the active cart |
| `POST` | `/api/v1/cart/park` | Park the active cart |
| `POST` | `/api/v1/checkout/validate` | Return authoritative cart, price, address, serviceability, coupon, and payment quote |
| `POST` | `/api/v1/checkout` | Create an idempotent order; sends `Idempotency-Key` |
| `POST` | `/api/v1/payments/:orderId/verify` | Verify signature, provider payment/order, capture, and persist paid state |
| `POST` | `/api/v1/payments/:orderId/cancel` | Reconcile provider status before cancelling an unpaid online order |

Cart and checkout routes require a customer access token. A cart contains products from one store;
adding from another store parks the previous cart. Prices, inventory, delivery fees, taxes, and
coupons are computed on the server in integer paise. Current pricing is a 5% tax, ₹20 delivery
below ₹299, `SAVE10` (₹10 off over ₹199), and `FRESH15` (15% off, capped at ₹50, over ₹299).
These values are backend policy constants and should be aligned with product/business decisions
before production.

Checkout re-reads catalogue, address, and inventory inside a MongoDB transaction. It reserves
inventory for online orders and decrements stock for COD orders. Idempotency keys are unique per
customer and return the original order on a matching retry; reusing a key for a different request
returns `409`. Online payments are captured server-side after signature and provider verification.
Closing the native checkout calls the cancellation route, which checks provider state before
releasing reservations and restoring the cart. A one-minute worker reconciles expired pending
payments; provider errors leave the order and reservation pending for a later retry.

Payment credentials must be Razorpay test keys (`rzp_test_...`). The service has no payment
webhook or refund workflow, so it must not be treated as production-ready: a late provider payment
after a pending order is cancelled requires operational reconciliation. Do not rely on client
callbacks alone as an asynchronous payment notification.

## Tests

```sh
npm test
```

Integration tests use an in-memory single-node MongoDB replica set and a mocked Razorpay provider.
They cover customer OTP registration, single-use registration tokens, role-field rejection, OTP attempt limits,
pending rider applications, login, refresh rotation, profile access, and logout revocation.
Home API integration tests cover catalogue/search/pagination, live inventory, category grouping,
customer ownership, default-address selection, order history/detail/tracking/status filters,
notification inbox/preferences/ownership, order placement/cancellation notices, reorder availability, product details, wishlist
ownership/idempotency/snapshots, order cancellation and inventory restoration, order-rating writes and aggregates, and public review
filtering/privacy/pagination. Commerce tests cover cart ownership and parked carts, authoritative
quotes, COD stock commit and idempotent retries, online payment signature/capture, ownership,
duplicate verification, cancellation, and reservation restoration. The frontend cart API tests
also exercise the payment-cancel call.
