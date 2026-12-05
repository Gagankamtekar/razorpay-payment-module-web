# Razorpay Web Payment Module

A web-only Razorpay Checkout module for React websites, with an Express and MySQL back end.

- **Works in:** React websites (Vite, Create React App, Next.js) in a browser.
- **Does not work in:** native apps (Expo Go, Android or iOS apps).

---

## Current status (updated December 5, 2026)

**Overall: about 75% complete. Ready for Razorpay Test Mode. Not yet ready for live payments.**

| Area | Status |
|---|---|
| Server-side product catalog (`products.js`), browser sends `productId` only | Done |
| Order amount set on the server and saved to MySQL | Done |
| Payment verification: signature, order, amount, currency, capture | Done |
| Order marked paid only once; paid orders are never overwritten | Done |
| Admin key required for `/history` and `/refund` | Done |
| SQL queries use parameters | Done |
| Database migration with a custom database name (`--name`) | Done |
| React card: sends `productId`, checks the response before using it | Done |
| Automated tests | Not started (`npm test` is a placeholder) |
| Razorpay webhook (`payment.captured`) | Not implemented |
| Rate limiting on public routes | Not implemented |

---

## Security status

### Done

- Payment signature is checked with HMAC-SHA256 before anything is trusted.
- The price comes from `razorpay-backend/products.js`, looked up by `productId`. The browser cannot set the amount.
- `/verify` fetches the order and payment from Razorpay and checks the order ID, amount, currency, and capture status.
- `/verify` only accepts orders that were created by this server.
- A paid order is never changed back to failed, and repeated `/verify` calls do not change it.
- SQL queries use parameters, which protects against SQL injection.
- The admin key is compared with `crypto.timingSafeEqual` in `requireAdmin`.
- The Key Secret stays on the server. `.env` is excluded by `.gitignore`.

### Open (must be fixed before live payments)

1. **CORS allows any origin.** `CORS_ORIGIN` defaults to `*` in the code and in `.env.example`. Set it to your exact website address.
2. **Admin routes use one shared static key.** There is no login and no per-user identity. Block `/history` and `/refund` at your server or firewall, or put them behind your own admin login.
3. **No rate limiting** on `/create-order` or `/verify`. Anyone can create many orders.
4. **Signature comparison uses `!==`** in `/verify` instead of `crypto.timingSafeEqual`.
5. **`/verify` is public.** Anyone who knows an order ID can mark a "created" order as "failed" by sending a bad signature.
6. **Error text is sent to the client.** `/history` and `/refund` return `e.message` on a 500 error.
7. **`/history` input is not checked.** `limit` has no upper bound, and `limit` and `offset` are not validated as numbers.
8. **Refunds are not checked against the database.** `paymentId` is not verified before refunding. A partial refund is recorded as `refunded`, the same as a full refund.
9. **No Razorpay webhook.** If the customer closes the browser after paying, the order stays `created` and is not updated automatically.
10. **Customer email is not validated** before it is saved.
11. **No automated tests.**
12. **`migrate.js` takes the DB password on the command line,** so it can appear in shell history.

---

## Requirements

- Node.js (LTS) and npm
- MySQL server
- Razorpay account in Test Mode (Key ID starts with `rzp_test_`)
- A React website

---

## Setup

### 1. Install the back end

```bash
cd razorpay-backend
npm install
cd ..
```

### 2. Create `.env`

Copy `razorpay-backend/.env.example` to `razorpay-backend/.env` and fill in:

| Setting | What to enter |
|---|---|
| `RAZORPAY_KEY_ID` | Your Test Key ID (starts with `rzp_test_`) |
| `RAZORPAY_KEY_SECRET` | Your Test Key Secret. Keep it private |
| `DB_HOST` | `localhost` or your MySQL address |
| `DB_USER` | Your MySQL user, for example `root` |
| `DB_PASS` | Your MySQL password |
| `DB_NAME` | `payments_db`, or your own name (must match step 3) |
| `CORS_ORIGIN` | `*` for testing only. Use your site address in production, for example `https://myshop.com` |
| `ADMIN_API_KEY` | A long random string (see below) |

Create the admin key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Create the database table

```bash
node razorpay-backend/database/migrate.js --db "MYSQL" --user "root" --pass "your_password"
```

If `DB_NAME` is not `payments_db`, add `--name "your_db_name"`. The two names must match.

### 4. Add your products

Edit `razorpay-backend/products.js`. Each product has a `productId` key, a title, and a price in rupees:

```js
const PRODUCTS = {
  course101: { title: 'Course 101', amount: 999 },
  ebook01:   { title: 'Ebook',      amount: 199 },
};
```

Restart the back end after you change this file.

### 5. Start the back end

**Option A: standalone server**

```bash
node razorpay-backend/server.js
```

This starts the API on `http://localhost:5000`.

**Option B: your own Express server**

```js
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/payments', require('./razorpay-backend/paymentApis'));
```

Check that it works. A working back end returns `[]`:

```bash
curl -H "x-admin-key: YOUR_ADMIN_API_KEY" http://localhost:5000/api/payments/history
```

### 6. Add the React component

Copy `frontend/paymentmodule.jsx` into your project, for example to `src/components/paymentmodule.jsx`.

### 7. Add the payment card

```jsx
import { RazorpayPaymentCard } from './components/paymentmodule';

export default function App() {
  return (
    <RazorpayPaymentCard
      apiBase="http://localhost:5000/api/payments"
      productId="course101"
      title="Course 101"
      desc="A short description"
      price={999}
      currency="INR"
      email="customer@example.com"
      themeColor="#2f80ed"
      onSuccess={(res) => console.log('Paid', res)}
      onFailure={(err) => console.log('Failed', err)}
    />
  );
}
```

**Important:** `productId` is required, and it must match a key in `products.js`. The `price` prop is for display only. The amount actually charged comes from `products.js`, so keep the two values equal.

---

## Card props

| Prop | Default | Description |
|---|---|---|
| `apiBase` | `/api/payments` | Address of the back end routes |
| `productId` | none (required) | Key in `products.js`, for example `course101` |
| `title` | `Payment` | Product name shown on the card and in the Razorpay window |
| `desc` | empty | Short description |
| `image` | none | Image shown at the top of the card |
| `price` | `0` | Price in rupees, for display only |
| `currency` | `INR` | Currency code |
| `email` | empty | Pre-fills the email and saves it with the order |
| `themeColor` | `#2f80ed` | Button and Razorpay window color |
| `buttonText` | `Pay [price] with Razorpay` | Button label |
| `onSuccess` | none | Called after the payment is verified |
| `onFailure` | none | Called when the order, payment, or verification fails |

---

## Back end routes

| Method | Route | Description |
|---|---|---|
| POST | `/create-order` | Body: `{ productId, email }`. Looks up the price, creates a Razorpay order, and saves it as `created` |
| POST | `/verify` | Body: `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }`. Checks the payment and marks it `paid` or `failed` |
| GET | `/history` | Lists saved payments, newest first. Requires header `x-admin-key`. Query: `?limit=50&offset=0` |
| POST | `/refund` | Body: `{ paymentId, amount? }`. `amount` is optional and in paise. Full refund if omitted. Requires header `x-admin-key` |

Payment statuses: `created`, `paid`, `failed`, `refunded`.

### Refund example

```bash
curl -X POST http://localhost:5000/api/payments/refund \
  -H "Content-Type: application/json" \
  -H "x-admin-key: YOUR_ADMIN_API_KEY" \
  -d '{"paymentId":"pay_XXXXXXXX"}'
```

---

## Testing

1. Start the back end and your website.
2. Click the Pay button and pay with a Razorpay test card or test UPI ID.
3. Check the payment in `/history`. It should show `paid`.
4. Test a refund with a `pay_...` ID from `/history`.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Unknown product` | `productId` is missing or does not match a key in `products.js`. Restart the back end after editing it |
| `401 Unauthorized` | `x-admin-key` is missing or does not match `ADMIN_API_KEY` |
| Failed to fetch / network error | The back end is not running, or `apiBase` is wrong |
| Payment stays `created` | The browser did not finish `/verify`. Check the back end logs and the Razorpay dashboard (webhook not yet implemented) |
| `Amount mismatch` | The saved amount and Razorpay's order amount differ. Do not change prices between create and pay |
| Migration: access denied | Check the MySQL user and password |
| Database does not exist | `DB_NAME` and the `--name` value in migration do not match |

---

## Before going live

Complete every item. Items marked Open above must be handled first.

- [ ] Replace test keys with live keys in the production `.env` only
- [ ] Serve the website and API over HTTPS
- [ ] Set `CORS_ORIGIN` to your exact website address
- [ ] Use a unique, long `ADMIN_API_KEY` for each environment
- [ ] Block public access to `/history` and `/refund`, or put them behind an admin login
- [ ] Add a Razorpay webhook for `payment.captured`
- [ ] Add rate limiting to `/create-order` and `/verify`
- [ ] Fix the Open items 4 to 12 above, or accept the risk in writing
- [ ] Test success, failure, cancel, partial refund, and full refund in Test Mode