import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

import { env } from '../config/env';
import { AppError } from '../utils/errors';

interface PgLikeError {
  code?: string;
  message?: string;
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found.`,
    },
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: err.issues.map((issue) => ({
          field: issue.path.join('.') || 'body',
          message: issue.message,
        })),
      },
    });
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      },
    });
    return;
  }

  const pgErr = err as PgLikeError;
  if (pgErr && typeof pgErr.code === 'string') {
    if (pgErr.code === '22P02') {
      res.status(400).json({
        error: {
          code: 'INVALID_INPUT_FORMAT',
          message: 'Invalid identifier or input format.',
        },
      });
      return;
    }
    if (pgErr.code === '23505') {
      res.status(409).json({
        error: {
          code: 'CONFLICT',
          message: 'A record with this unique value already exists.',
        },
      });
      return;
    }
    if (pgErr.code === '23514' || pgErr.code === '23502') {
      res.status(400).json({
        error: {
          code: 'CONSTRAINT_VIOLATION',
          message: 'Input violates database validation rules.',
        },
      });
      return;
    }
    if (pgErr.code === '42501') {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'You do not have permission to perform this action.',
        },
      });
      return;
    }
    if (pgErr.code === 'P0001') {
      if (env.NODE_ENV !== 'test') {
        console.error(
          'Database rule violation (P0001):',
          pgErr.message || 'Unspecified database rule error'
        );
      }
      res.status(403).json({
        error: {
          code: 'FORBIDDEN_OPERATION',
          message: 'The requested operation was rejected by a database rule.',
        },
      });
      return;
    }
  }

  if (env.NODE_ENV !== 'test') {
    console.error('Unhandled API error:', err instanceof Error ? err.message : err);
  }

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred.',
    },
  });
}
