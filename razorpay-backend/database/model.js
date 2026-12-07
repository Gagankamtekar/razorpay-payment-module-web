const mysql2 = require('mysql2/promise');

let pool;
function getPool() {
  if (!pool) {
    pool = mysql2.createPool({
      host: process.env.DB_HOST || 'localhost',
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_NAME || 'payments_db',
      waitForConnections: true,
      connectionLimit: 10,
    });
  }
  return pool;
}

async function createPayment({ orderId, amount, currency, title, email }) {
  await getPool().query(
    `INSERT INTO payments (razorpay_order_id, amount, currency, title, customer_email)
     VALUES (?, ?, ?, ?, ?)`,
    [orderId, amount, currency, title || null, email || null]
  );
}

// Only an unpaid order can be marked paid. Repeated /verify calls change nothing.
async function markPaid(orderId, paymentId, signature) {
  await getPool().query(
    `UPDATE payments
     SET status = 'paid', razorpay_payment_id = ?, razorpay_signature = ?
     WHERE razorpay_order_id = ? AND status <> 'paid'`,
    [paymentId, signature, orderId]
  );
}

// Only an unpaid order can be marked failed, so a paid order is never overwritten.
async function markFailed(orderId) {
  await getPool().query(
    `UPDATE payments SET status = 'failed'
     WHERE razorpay_order_id = ? AND status = 'created'`,
    [orderId]
  );
}

async function markRefunded(paymentId) {
  await getPool().query(
    `UPDATE payments SET status = 'refunded' WHERE razorpay_payment_id = ?`,
    [paymentId]
  );
}

async function listPayments(limit = 50, offset = 0) {
  const [rows] = await getPool().query(
    `SELECT * FROM payments ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [Number(limit), Number(offset)]
  );
  return rows;
}

async function getPaymentByOrder(orderId) {
  const [rows] = await getPool().query(
    `SELECT * FROM payments WHERE razorpay_order_id = ?`,
    [orderId]
  );
  return rows[0] || null;
}

// Step 7: admin login lookup. Returns null if the username does not exist.
async function getAdminByUsername(username) {
  const [rows] = await getPool().execute(
    'SELECT id, username, password_hash FROM admins WHERE username = ?',
    [username]
  );
  return rows[0] || null;
}

// Step 7: records an admin action (for example a refund) in the audit table.
async function insertAudit(adminId, action, paymentId) {
  await getPool().execute(
    'INSERT INTO admin_audit (admin_id, action, payment_id) VALUES (?, ?, ?)',
    [adminId, action, paymentId || null]
  );
}

module.exports = {
  createPayment,
  markPaid,
  markFailed,
  markRefunded,
  listPayments,
  getPaymentByOrder,
  getAdminByUsername,
  insertAudit,
};