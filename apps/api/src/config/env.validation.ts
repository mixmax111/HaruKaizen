import { z } from 'zod';

export const DEV_ALTCHA_HMAC_KEY = 'harukaizen_local_altcha_hmac_secret_key_32_chars_2026';

const envSchema = z
  .object({
    DATABASE_URL: z.string().url({ message: 'DATABASE_URL deve essere una URL valida (postgresql://...)' }),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    JWT_SECRET: z.string().min(32, {
      message: 'JWT_SECRET deve essere di almeno 32 caratteri',
    }),
    JWT_REFRESH_SECRET: z.string().min(32, {
      message: 'JWT_REFRESH_SECRET deve essere di almeno 32 caratteri e diverso da JWT_SECRET',
    }),
    ENCRYPTION_KEY: z.string().length(64, {
      message: 'ENCRYPTION_KEY deve essere di esattamente 64 caratteri hex (32 byte)',
    }),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    WEB_ORIGIN: z.string().url().default('http://localhost:3001'),
    NODE_ENV: z.string().optional(),
    ALTCHA_HMAC_KEY: z.string().min(16).default(DEV_ALTCHA_HMAC_KEY),
    TRUST_PROXY: z.string().optional(),
    COOKIE_SECURE: z.string().optional(),
    API_PUBLIC_URL: z.string().optional(),
    LOG_LEVEL: z.string().optional(),
    BACKUP_DIR: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const nodeEnv = data.NODE_ENV ?? process.env.NODE_ENV;
    if (nodeEnv === 'production' && data.ALTCHA_HMAC_KEY === DEV_ALTCHA_HMAC_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ALTCHA_HMAC_KEY'],
        message: 'ALTCHA_HMAC_KEY è obbligatoria in produzione e non può usare il valore predefinito di sviluppo',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    const errors = result.error.issues
      .map((e: z.ZodIssue) => `  ❌ ${e.path.join('.')}: ${e.message}`)
      .join('\n');
    throw new Error(`\n🔴 Validazione .env fallita:\n${errors}\n`);
  }

  return result.data;
}
