/**
 * Add your own products here with their exact price in INR (rupees).
 * Keep a unique key (productId) for each item, e.g., 'course101', 'plan_pro'.
 * The server automatically converts `amount` to paise during order creation.
 */
const PRODUCTS = {
  // Replace or add your products below:
  course101: { title: 'Course 101', amount: 999 },
  ebook01:   { title: 'Ebook',      amount: 199 },
};

module.exports = PRODUCTS;