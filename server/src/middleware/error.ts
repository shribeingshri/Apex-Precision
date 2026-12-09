import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AuthorizationError } from '../services/authorization';

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: err.errors[0]?.message || 'Invalid request payload.',
      details: err.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      })),
    });
    return;
  }

  if (err instanceof AuthorizationError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
    });
    return;
  }

  const statusCode = typeof err?.status === 'number' ? err.status : typeof err?.statusCode === 'number' ? err.statusCode : 500;

  if (statusCode >= 500) {
    console.error('[Server Error]', {
      name: err?.name,
      code: err?.code,
      message: err?.message,
    });
  }

  res.status(statusCode).json({
    error: statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : err?.code || 'REQUEST_ERROR',
    message:
      statusCode >= 500 && env.isProduction
        ? 'An internal server error occurred.'
        : err?.message || 'An unexpected error occurred processing your request.',
  });
}
