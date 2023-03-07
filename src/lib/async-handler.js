/**
 * Wrap an async route handler so a rejected promise is forwarded to Express's
 * error pipeline instead of becoming an unhandled rejection. Lets handlers use
 * plain `async/await` and `throw` without a try/catch in every function.
 */
export const asyncHandler = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);
