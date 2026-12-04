require('@testing-library/jest-dom');
// Use a fresh signing key for each test worker.
process.env.JWT_SECRET = require('crypto').randomBytes(32).toString('hex');

// jsdom's URL predates the browser URL.canParse API used by sanitize-url.
if (!URL.canParse) {
  URL.canParse = (value, base) => {
    try {
      new URL(value, base);
      return true;
    } catch {
      return false;
    }
  };
}
