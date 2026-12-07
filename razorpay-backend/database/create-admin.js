const path = require('path');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 12) {
  console.error('Usage: node create-admin.js <username> <password of at least 12 characters>');
  process.exit(1);
}

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME,
  });
  const hash = await bcrypt.hash(password, 12);
  await conn.execute('INSERT INTO admins (username, password_hash) VALUES (?, ?)', [username, hash]);
  console.log('Admin created:', username);
  await conn.end();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});