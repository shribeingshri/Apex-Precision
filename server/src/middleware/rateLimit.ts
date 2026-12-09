import { Request, Response, NextFunction } from 'express';

interface RateBucket {
  count: number;
  resetAt: number;
}

const stores = new Set<Map<string, RateBucket>>();

export function resetAllRateLimiters(): void {
  for (const store of stores) {
    store.clear();
  }
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  keyPrefix: string;
  message?: string;
  keyGenerator?: (req: Request) => string;
}) {
  const store = new Map<string, RateBucket>();
  stores.add(store);

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();

    // Opportunistic cleanup to prevent unbounded memory growth
    if (store.size > 5000) {
      for (const [k, v] of store.entries()) {
        if (v.resetAt <= now) {
          store.delete(k);
        }
      }
    }

    const clientKey = options.keyGenerator
      ? options.keyGenerator(req)
      : req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${clientKey}`;

    let bucket = store.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = {
        count: 0,
        resetAt: now + options.windowMs,
      };
      store.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, options.max - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(options.max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (bucket.count > options.max) {
      res.setHeader('Retry-After', String(resetSeconds));
      res.status(429).json({
        error: 'TOO_MANY_REQUESTS',
        message:
          options.message ||
          `Too many requests. Please wait ${resetSeconds} seconds before retrying.`,
        retryAfterSeconds: resetSeconds,
      });
      return;
    }

    next();
  };
}
