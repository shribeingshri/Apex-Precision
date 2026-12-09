"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorHandler = errorHandler;
const zod_1 = require("zod");
const env_1 = require("../config/env");
const authorization_1 = require("../services/authorization");
function errorHandler(err, _req, res, _next) {
    if (err instanceof zod_1.ZodError) {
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
    if (err instanceof authorization_1.AuthorizationError) {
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
        message: statusCode >= 500 && env_1.env.isProduction
            ? 'An internal server error occurred.'
            : err?.message || 'An unexpected error occurred processing your request.',
    });
}
