import 'dotenv/config';
import { z } from 'zod';

const defaultPublicUrl = process.env.RENDER_EXTERNAL_URL?.trim() || 'http://localhost:3000';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  PUBLIC_URL: z.string().default(defaultPublicUrl),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgres://secrethitler:change-me@localhost:5432/secrethitler'),
  MIN_PLAYERS: z.coerce.number().int().min(3).max(10).default(5),
  START_DELAY_SECONDS: z.coerce.number().int().min(0).default(30),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('Secret Hitler Online <hello@example.com>'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
