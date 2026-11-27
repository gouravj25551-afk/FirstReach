import 'dotenv/config';
import { z } from 'zod';

// .env files commonly leave unset keys as `KEY=`, which dotenv loads as ''.
// Treat that the same as "not set" instead of failing min-length checks.
const optionalString = () =>
  z.preprocess((value) => (value === '' ? undefined : value), z.string().min(1).optional());

// z.coerce.boolean() is a trap for env vars: Boolean("false") is true in JS,
// so DRY_RUN=false would coerce to true. Parse the actual string instead.
const envBoolean = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (value === undefined || value === '') return defaultValue;
    if (typeof value === 'string') return ['true', '1', 'yes'].includes(value.toLowerCase());
    return value;
  }, z.boolean());

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),

  AI_PROVIDER: z.enum(['anthropic', 'claude-code']).default('anthropic'),
  AI_MODEL: z.string().min(1).default('claude-sonnet-4-5'),
  AI_API_KEY: optionalString(),
  AI_MODEL_EXTRACT: optionalString(),
  AI_MODEL_DRAFT: optionalString(),

  // Only used when AI_PROVIDER=claude-code: where request/response files are
  // exchanged with the /niche-* skills, and how long the pipeline waits.
  AI_QUEUE_DIR: z.string().min(1).default('.queue'),
  AI_QUEUE_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  AI_QUEUE_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),

  MAX_PAGES_PER_RUN: z.coerce.number().int().positive().default(25),
  MAX_SEARCHES_PER_RUN: z.coerce.number().int().positive().default(5),

  DB_PATH: z.string().min(1).default('./data/niche-outreach.sqlite'),
  PROFILE_PATH: z.string().min(1).default('./profile.md'),
  // --- Trust scoring (Phase 4) ---
  TRUST_WEIGHTS_PATH: z.string().min(1).default('./trust-weights.json'),

  GOOGLE_SEARCH_API_KEY: optionalString(),
  GOOGLE_SEARCH_ENGINE_ID: optionalString(),

  // --- Contact finders (Phase 6) ---
  HUNTER_API_KEY: optionalString(),
  APOLLO_API_KEY: optionalString(),

  // --- YC seed list (Phase 6) ---
  YC_SEED_PATH: optionalString(),

  GMAIL_CLIENT_ID: optionalString(),
  GMAIL_CLIENT_SECRET: optionalString(),
  GMAIL_REDIRECT_URI: optionalString(),
  GMAIL_REFRESH_TOKEN: optionalString(),

  SMTP_HOST: optionalString(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optionalString(),
  SMTP_PASS: optionalString(),

  // --- Sending (Phase 3) ---
  SEND_PROVIDER: z.enum(['gmail', 'smtp']).default('smtp'),
  SENDER_EMAIL: optionalString(),
  DRY_RUN: envBoolean(false),
  DAILY_SEND_LIMIT: z.coerce.number().int().positive().default(20),

  // --- Follow-up (Phase 3) ---
  FOLLOW_UP_DELAY_DAYS: z.coerce.number().int().positive().default(7),
  // Standard 5-field cron syntax, checked once a day by default (09:00 server time).
  FOLLOW_UP_CRON_SCHEDULE: z.string().min(1).default('0 9 * * *'),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Parses and validates process.env. Throws with a readable message (never
 * logging secret values) if required config is missing or malformed.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return result.data;
}
