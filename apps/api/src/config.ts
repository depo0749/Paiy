import 'dotenv/config';
import { z } from 'zod';
const envSchema = z.object({
 PORT:z.coerce.number().int().positive().default(4000), DATABASE_URL:z.string().min(1), REDIS_URL:z.string().min(1),
 JWT_SECRET:z.string().min(32), ENCRYPTION_KEY:z.string().min(32), CORS_ORIGIN:z.string().default('http://localhost:5173'),
 COOKIE_SECURE:z.enum(['true','false']).default('false'), GITHUB_CLIENT_ID:z.string().optional(),
 GITHUB_CLIENT_SECRET:z.string().optional(), GITHUB_CALLBACK_URL:z.string().url().default('http://localhost:4000/api/auth/github/callback'),
 FRONTEND_URL:z.string().url().default('http://localhost:5173'), SANDBOX_DOCKER_HOST:z.string().url().default('http://sandbox-engine:2375'),
 MINECRAFT_TEST_CLIENT_IMAGE:z.string().min(1).default('node:26-alpine'),
});
export const config=envSchema.parse(process.env);