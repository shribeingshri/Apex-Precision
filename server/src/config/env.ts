import crypto from 'crypto';
import os from 'os';
import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const FORBIDDEN_SECRET_PATTERNS = [
  'replace_with_',
  'changeme',
  'secret123',
  'password123',
  'manufacturing_erp_enterprise_jwt_super_secret_key',
];

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5001),
  DATABASE_URL: z.string().min(10, 'DATABASE_URL environment variable is required'),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET environment variable is required and must be at least 32 characters long')
    .refine(
      (val) => !FORBIDDEN_SECRET_PATTERNS.some((pattern) => val.toLowerCase().includes(pattern)),
      'JWT_SECRET contains a forbidden default or placeholder value'
    ),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters long when provided')
    .optional(),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  CORS_ORIGIN: z.string().optional(),
  BOOTSTRAP_SETUP_TOKEN: z
    .string()
    .min(16, 'BOOTSTRAP_SETUP_TOKEN must be at least 16 characters when set')
    .optional(),
});

export interface ValidatedConfig {
  nodeEnv: 'development' | 'test' | 'staging' | 'production';
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  accessTokenSecret: string;
  refreshTokenSecret: string;
  mfaEncryptionKey: Buffer;
  accessTokenTtl: string;
  refreshTokenTtlDays: number;
  corsOrigins: string[];
  bootstrapSetupToken?: string;
  useEmbeddedDb: boolean;
}

export function validateEnv(rawEnv: NodeJS.ProcessEnv = process.env): ValidatedConfig {
  const parsed = EnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.errors
      .map((e) => `${e.path.join('.') || 'ENV'}: ${e.message}`)
      .join('; ');
    throw new Error(`[FATAL CONFIG ERROR] Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;
  const isProduction = data.NODE_ENV === 'production';

  const corsOrigins = data.CORS_ORIGIN
    ? data.CORS_ORIGIN.split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    : isProduction
    ? []
    : ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173'];

  const refreshTokenSecret =
    data.JWT_REFRESH_SECRET ||
    crypto.createHmac('sha256', data.JWT_SECRET).update('apex-erp:refresh-token-v1').digest('hex');

  const mfaEncryptionKey = crypto
    .createHmac('sha256', data.JWT_SECRET)
    .update('apex-erp:mfa-aes-256-gcm-v1')
    .digest();

  return {
    nodeEnv: data.NODE_ENV,
    isProduction,
    port: data.PORT,
    databaseUrl: data.DATABASE_URL,
    accessTokenSecret: data.JWT_SECRET,
    refreshTokenSecret,
    mfaEncryptionKey,
    accessTokenTtl: data.ACCESS_TOKEN_TTL,
    refreshTokenTtlDays: data.REFRESH_TOKEN_TTL_DAYS,
    corsOrigins,
    bootstrapSetupToken: data.BOOTSTRAP_SETUP_TOKEN,
    useEmbeddedDb: rawEnv.USE_EMBEDDED_DB === 'true',
  };
}

export let envConfigurationError: string | null = null;

function loadRuntimeEnv(): ValidatedConfig {
  const embeddedMode =
    process.env.USE_EMBEDDED_DB === 'true' || !process.env.DATABASE_URL?.trim();

  if (embeddedMode) {
    const derivedJwtSecret =
      process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32
        ? process.env.JWT_SECRET
        : crypto
            .createHash('sha256')
            .update(
              `apex-precision-showcase:${
                process.env.VERCEL_PROJECT_ID ||
                process.env.VERCEL_URL ||
                os.hostname()
              }`
            )
            .digest('hex');

    const synthesizedEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: 'embedded://memory/apex_precision_showcase',
      JWT_SECRET: derivedJwtSecret,
      USE_EMBEDDED_DB: 'true',
    };
    return validateEnv(synthesizedEnv);
  }

  try {
    return validateEnv();
  } catch (err: any) {
    if (!process.env.VERCEL) {
      throw err;
    }
    envConfigurationError = err?.message || 'Missing required environment variables.';
    console.error(envConfigurationError);
    return {
      nodeEnv: 'production',
      isProduction: true,
      port: Number(process.env.PORT) || 5001,
      databaseUrl: '',
      accessTokenSecret: '',
      refreshTokenSecret: '',
      mfaEncryptionKey: Buffer.alloc(32),
      accessTokenTtl: '15m',
      refreshTokenTtlDays: 7,
      corsOrigins: [],
      useEmbeddedDb: false,
    };
  }
}

export const env = loadRuntimeEnv();
