require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const express = require('express');
const crypto = require('crypto');
const Razorpay = require('razorpay');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const model = require('./database/model');
const PRODUCTS = require('./products');

const router = express.Router();

// Used when the username does not exist, so the response time does not reveal which usernames are valid.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,         // 15 minutes
  limit: 5,                         // 5 login attempts per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again later.' },
});

// CORS: only the origins listed in CORS_ORIGIN (comma-separated) may call these APIs from a browser.
// Example: CORS_ORIGIN=http://shop.example.com,http://localhost:3000
// If CORS_ORIGIN is not set, no browser origin is allowed. Server-to-server calls (curl, backend) are not affected.
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

router.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

/**
 * Middleware to secure admin-only API routes (e.g., payment history, refunds).
 * It allows the request only if the browser sent a valid admin session cookie from a successful login.
 */
function requireAdmin(req, res, next) {
  if (!req.session || !req.session.adminId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

// Creates a Razorpay order and saves the payment record using the server-side product price for the given productId.
router.post('/create-order', async (req, res) => {
  try {
    const { productId, email } = req.body;
    const product = PRODUCTS.find((item) => item.productId === productId);
    if (!product) {
      return res.status(400).json({ error: 'Unknown product' });
    }

    const paise = product.price * 100;
    const currency = 'INR';
    const order = await razorpay.orders.create({
      amount: paise,
      currency,
      receipt: `rcpt_${Date.now()}`,
    });

    await model.createPayment({
      orderId: order.id, amount: paise, currency,
      title: product.title, email,
    });

    res.json({ orderId: order.id, amount: paise, currency, keyId: process.env.RAZORPAY_KEY_ID });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not create order' });
  }
});

// Verifies the Razorpay payment signature, order/payment status and saved amount, and marks the order paid once.
router.post('/verify', async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    // 1. Signature must match
    const expected = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');
    if (expected !== razorpay_signature) {
      await model.markFailed(razorpay_order_id);
      return res.status(400).json({ success: false, error: 'Signature mismatch' });
    }

    // 2. The order must be one we created
    const saved = await model.getPaymentByOrder(razorpay_order_id);
    if (!saved) return res.status(404).json({ success: false, error: 'Unknown order' });

    // 3. Razorpay must say the order is paid, for the amount we saved
    const order = await razorpay.orders.fetch(razorpay_order_id);
    if (order.status !== 'paid') {
      return res.status(400).json({ success: false, error: 'Order not paid' });
    }
    if (Number(order.amount) !== Number(saved.amount) || order.currency !== saved.currency) {
      await model.markFailed(razorpay_order_id);
      return res.status(400).json({ success: false, error: 'Amount mismatch' });
    }

    // 4. The payment itself must match the order and be captured
    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    if (
      payment.order_id !== razorpay_order_id ||
      Number(payment.amount) !== Number(saved.amount) ||
      payment.status !== 'captured'
    ) {
      await model.markFailed(razorpay_order_id);
      return res.status(400).json({ success: false, error: 'Payment check failed' });
    }

    // 5. Mark paid only once
    if (saved.status !== 'paid') {
      await model.markPaid(razorpay_order_id, razorpay_payment_id, razorpay_signature);
    }
    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ success: false, error: 'Verification failed' });
  }
});

// Admin login. Checks the username and password, then starts an admin session.
router.post('/admin/login', loginLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Invalid input' });
  }

  const admin = await model.getAdminByUsername(username);
  const ok = await bcrypt.compare(password, admin ? admin.password_hash : DUMMY_HASH);
  if (!admin || !ok) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  // A new session ID after login prevents session fixation.
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'Login failed' });
    req.session.adminId = admin.id;
    req.session.adminUser = admin.username;
    res.json({ ok: true, admin: admin.username });
  });
});

// Admin logout. Ends the session.
router.post('/admin/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// Payment history (admin only)
router.get('/history', requireAdmin, async (req, res) => {
  try {
    const rows = await model.listPayments(req.query.limit, req.query.offset);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Refund (admin only). Amount is optional, in paise; full refund if omitted.
router.post('/refund', requireAdmin, async (req, res) => {
  try {
    const { paymentId, amount } = req.body;
    const refund = await razorpay.payments.refund(paymentId, amount ? { amount } : {});
    await model.markRefunded(paymentId);
    await model.insertAudit(req.session.adminId, 'refund', paymentId);
    res.json({ success: true, refund });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;