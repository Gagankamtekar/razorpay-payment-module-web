const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const payments = require('./paymentApis');

const app = express();
app.use(express.json());

// Sessions are stored in MySQL, so they survive restarts and are shared by all server instances.
// The table "sessions" is created automatically the first time the server starts.
const sessionStore = new MySQLStore({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  clearExpired: true,                 // removes expired sessions from the table
  checkExpirationInterval: 15 * 60 * 1000, // every 15 minutes
});

// Admin login session. Must come before the payments routes.
app.use(session({
  name: 'sid',
  secret: process.env.SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,                              // page JavaScript cannot read the cookie
    sameSite: 'strict',                          // other websites cannot send the cookie
    secure: process.env.NODE_ENV === 'production', // HTTPS only in production
    maxAge: 30 * 60 * 1000,                      // logs out after 30 minutes
  },
}));

app.use('/api/payments', payments);

app.listen(5000, () => console.log('API on http://localhost:5000'));