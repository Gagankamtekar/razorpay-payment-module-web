# Razorpay Web Payment Module

A web-only Razorpay Checkout module for React websites, with an Express and MySQL back end.

- **Works in:** React websites (Vite, Create React App, Next.js) in a browser.
- **Does not work in:** native apps (Expo Go, Android or iOS apps).

---

## Current status (updated December 7, 2026)

**Overall: about 80% complete. Ready for Razorpay Test Mode. Not yet ready for live payments.**

| Area | Status |
|---|---|
| Server-side product catalog (`products.js`), browser sends `productId` only | Done |
| Order amount set on the server and saved to MySQL | Done |
| Payment verification: signature, order, amount, currency, capture | Done |
| Order marked paid only once; paid orders are never overwritten | Done |
| Admin login with named accounts, bcrypt passwords and sessions for `/history` and `/refund` | Done |
| Admin actions recorded in an audit log (refunds) | Done |
| Login rate limit (5 attempts per 15 minutes) | Done |
| CORS allowlist from `CORS_ORIGIN` (no `*`) | Done |
| Sessions stored in MySQL (`express-mysql-session`) | Done |
| SQL queries use parameters | Done |
| Database migration with a custom database name (`--name`) | Done |
| React card: sends `productId`, checks the response before using it | Done |
| Rate limiting on `/create-order` and `/verify` | Not implemented |
| Automated tests | Not started (`npm test` is a placeholder) |
| Razorpay webhook (`payment.captured`) | Not implemented |

---

## Security status

### Done

- Admin routes (`/history`, `/refund`) require a logged-in admin session. There is no shared admin key.
- Admin passwords are stored as bcrypt hashes. A dummy hash is checked for unknown usernames, so response times do not reveal which usernames exist.
- Admin login is limited to 5 attempts per 15 minutes per IP address.
- The admin session cookie is `httpOnly`, `sameSite: strict`, and sent only over HTTPS when `NODE_ENV=production`. Sessions expire after 30 minutes.
- The session ID is regenerated at login to prevent session fixation.
- Each refund is recorded in `admin_audit` with the admin who made it.
- CORS allows only the origins listed in `CORS_ORIGIN`. If it is not set, no browser origin is allowed.
- Payment signature is checked with HMAC-SHA256 before anything is trusted.
- The price comes from `razorpay-backend/products.js`, looked up by `productId`. The browser cannot set the amount.
- `/verify` fetches the order and payment from Razorpay and checks the order ID, amount, currency, and capture status.
- `/verify` only accepts orders that were created by this server.
- A paid order is never changed back to failed, and repeated `/verify` calls do not change it.
- SQL queries use parameters, which protects against SQL injection.
- The Key Secret stays on the server. `.env` is excluded by `.gitignore`.

### Open (must be fixed before live payments)

1. **No rate limiting on `/create-order` or `/verify`.** Anyone can create many orders.
2. **Signature comparison uses `!==`** in `/verify` instead of `crypto.timingSafeEqual`.
3. **`/verify` is public.** Anyone who knows an order ID can mark a "created" order as "failed" by sending a bad signature.
4. **Error text is sent to the client.** `/history` and `/refund` return `e.message` on a 500 error.
5. **`/history` input is not checked.** `limit` has no upper bound, and `limit` and `offset` are not validated as numbers.
6. **Refunds are not checked against the database.** `paymentId` is not verified before refunding. A partial refund is recorded as `refunded`, the same as a full refund. If Razorpay succeeds but the database update fails, the two records disagree.
7. **No Razorpay webhook.** If the customer closes the browser after paying, the order stays `created` and is not updated automatically.
8. **Customer email is not validated** before it is saved.
9. **No automated tests.**
10. **The DB password is passed on the command line** in `migrate.js` and `create-admin.js`, so it can appear in shell history.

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
| `DB_USER` | Your MySQL user. Use a dedicated user, not `root`, in production |
| `DB_PASS` | Your MySQL password |
| `DB_NAME` | `payments_db`, or your own name (must match step 3) |
| `CORS_ORIGIN` | Your website address, for example `https://myshop.com`. Comma-separate several. Never `*` |
| `NODE_ENV` | `development` for testing. `production` on the live server |
| `SESSION_SECRET` | A long random value (see below) |

Create the session secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Do not put real values for `RAZORPAY_KEY_SECRET` or `SESSION_SECRET` in `.env.example`.

### 3. Create the database tables

Run the payments migration:

```bash
node razorpay-backend/database/migrate.js --db "MYSQL" --user "your_mysql_user" --pass "your_password"
```

If `DB_NAME` is not `payments_db`, add `--name "your_db_name"`. The two names must match.

Then create the admin tables. Run `razorpay-backend/database/admin-schema.sql` in MySQL against your `DB_NAME` database.

The session table `sessions` is created automatically when the server starts.

### 4. Create an admin account

```bash
node razorpay-backend/database/create-admin.js yourname "a-password-of-at-least-12-characters"
```

Run this once for each admin. The password is visible in your shell history, so clear it afterwards or run the command in a private terminal.

### 5. Add your products

Edit `razorpay-backend/products.js`. Each product has a `productId` key, a title, and a price in rupees:

```js
const PRODUCTS = {
  course101: { title: 'Course 101', amount: 999 },
  ebook01:   { title: 'Ebook',      amount: 199 },
};
```

Restart the back end after you change this file.

### 6. Start the back end

**Option A: standalone server**

```bash
node razorpay-backend/server.js
```

This starts the API on `http://localhost:5000`.

**Option B: your own Express server**

Add the session middleware before the payments router, as in `server.js`:

```js
const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const payments = require('./razorpay-backend/paymentApis');

const app = express();
app.use(express.json());
app.use(session({
  name: 'sid',
  secret: process.env.SESSION_SECRET,
  store: new MySQLStore({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
  }),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 60 * 1000,
  },
}));
app.use('/api/payments', payments);
```

Check that the back end works. Log in, then open the history:

```bash
curl -i -c cookies.txt -X POST http://localhost:5000/api/payments/admin/login \
  -H "Content-Type: application/json" \
  -d '{"username":"yourname","password":"your-password"}'

curl -i -b cookies.txt http://localhost:5000/api/payments/history
```

The second command should return `[]`.

### 7. Add the React component

Copy `frontend/paymentmodule.jsx` into your project, for example to `src/components/paymentmodule.jsx`.

### 8. Add the payment card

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

### 9. Build the admin page (optional)

Admin pages on your site must send the session cookie. Use `credentials: 'include'` on every admin request:

```js
await fetch('http://localhost:5000/api/payments/admin/login', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username, password }),
});
```

Do not put any admin password or key in React code.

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

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/create-order` | Public | Body: `{ productId, email }`. Looks up the price, creates a Razorpay order, and saves it as `created` |
| POST | `/verify` | Public | Body: `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }`. Checks the payment and marks it `paid` or `failed` |
| POST | `/admin/login` | Public (rate limited) | Body: `{ username, password }`. Starts an admin session |
| POST | `/admin/logout` | Admin session | Ends the admin session |
| GET | `/history` | Admin session | Lists saved payments, newest first. Query: `?limit=50&offset=0` |
| POST | `/refund` | Admin session | Body: `{ paymentId, amount? }`. `amount` is optional and in paise. Full refund if omitted. The refund is recorded in the audit log |

Payment statuses: `created`, `paid`, `failed`, `refunded`.

### Refund example

Log in first (see step 6), then:

```bash
curl -X POST http://localhost:5000/api/payments/refund \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{"paymentId":"pay_XXXXXXXX"}'
```

---

## Testing

1. Start the back end and your website.
2. Click the Pay button and pay with a Razorpay test card or test UPI ID.
3. Log in as an admin and check the payment in `/history`. It should show `paid`.
4. Test a refund with a `pay_...` ID from `/history`.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Unknown product` | `productId` is missing or does not match a key in `products.js`. Restart the back end after editing it |
| `401 Unauthorized` on `/history` or `/refund` | You are not logged in, or the session cookie was not sent. Log in again and check `credentials: 'include'` |
| `429 Too many login attempts` | Wait 15 minutes, or restart the server only in development to clear the limiter |
| Blocked by CORS policy in the browser | The page address is not in `CORS_ORIGIN`. Check the scheme, port, and `www` |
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
- [ ] Set `NODE_ENV=production`
- [ ] Set `CORS_ORIGIN` to your exact website address
- [ ] Use a long, unique `SESSION_SECRET` for each environment
- [ ] Use a database session store (already in place with `express-mysql-session`)
- [ ] Create one admin account per person, and remove accounts that are no longer needed
- [ ] Block public access to `/history` and `/refund` at your server or firewall, in addition to the login
- [ ] Add a Razorpay webhook for `payment.captured`
- [ ] Add rate limiting to `/create-order` and `/verify`
- [ ] Fix the Open items 2 to 10 above, or accept the risk in writing
- [ ] Test success, failure, cancel, partial refund, and full refund in Test Mode