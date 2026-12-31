import { NextFunction, Request, RequestHandler, Response } from 'express';

import { AppError } from '../utils/errors';

export interface RateLimitOptions {
  name: string;
  windowMs: number;
  max: number;
  message?: string;
  skip?: (req: Request) => boolean;
  keyGenerator?: (req: Request) => string;
  now?: () => number;
}

export interface RateLimiterMiddleware extends RequestHandler {
  reset(): void;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 5000;

/**
 * Fixed-window in-memory rate limiter returning the standard ArtisanConnect
 * API error envelope (`429 RATE_LIMIT_EXCEEDED`).
 *
 * Uses Express `req.ip` so forwarded IP headers are only honored when Express
 * `trust proxy` is explicitly configured by the hosting environment.
 */
export function createRateLimiter(options: RateLimitOptions): RateLimiterMiddleware {
  const {
    name,
    windowMs,
    max,
    message = 'Too many requests. Please wait a moment and try again.',
    skip,
    keyGenerator = (req: Request) => req.ip || req.socket?.remoteAddress || 'unknown',
    now = () => Date.now(),
  } = options;

  const buckets = new Map<string, BucketEntry>();

  const pruneExpired = (currentMs: number): void => {
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= currentMs) {
        buckets.delete(key);
      }
    }
    if (buckets.size > MAX_BUCKETS) {
      // Bound memory strictly under high-cardinality IP traffic.
      const excess = buckets.size - MAX_BUCKETS;
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  };

  const middleware = ((req: Request, res: Response, next: NextFunction): void => {
    if (skip && skip(req)) {
      next();
      return;
    }

    const currentMs = now();
    if (buckets.size > MAX_BUCKETS) {
      pruneExpired(currentMs);
    }

    const key = `${name}:${keyGenerator(req)}`;
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= currentMs) {
      entry = { count: 0, resetAt: currentMs + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - currentMs) / 1000));

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(resetSeconds));
      next(new AppError(429, 'RATE_LIMIT_EXCEEDED', message));
      return;
    }

    next();
  }) as RateLimiterMiddleware;

  middleware.reset = () => {
    buckets.clear();
  };

  return middleware;
}
