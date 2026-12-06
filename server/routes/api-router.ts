import { Router } from 'express';

/** Forward rejected Express 4 handlers to the application's error middleware. */
export function createApiRouter() {
  const router = Router();
  for (const method of ['get', 'post', 'put', 'delete']) {
    const register = router[method].bind(router);
    router[method] = (path, ...handlers) => register(path, ...handlers.map((handler) => {
      if (typeof handler !== 'function' || handler.length >= 4) return handler;
      return (req, res, next) => {
        try {
          const result = handler(req, res, next);
          if (result && typeof result.catch === 'function') result.catch(next);
        } catch (error) {
          next(error);
        }
      };
    }));
  }
  return router;
}
