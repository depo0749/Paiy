# API, authentication and persistent task queue
## Setup
Copy root .env.example to .env, set strong JWT/database secrets, then run docker compose up --build.
For an existing DB, run infra/postgres/migrations/002_users_and_project_ownership.sql once. Fresh DBs receive the updated init schema.

## Authentication
- POST /api/auth/register: { "email", "password", "displayName" } (password min 10 chars)
- POST /api/auth/login: { "email", "password" }
- GET /api/auth/me: current account
- POST /api/auth/logout: clear session
- GET /api/auth/github: start OAuth if GitHub app credentials are configured
GitHub OAuth requires callback URL exactly matching GITHUB_CALLBACK_URL and read:user + user:email scopes. A verified primary email is required. Sessions use signed HTTP-only SameSite=Lax cookies; set COOKIE_SECURE=true behind HTTPS.

## Projects and tasks
All other /api routes require a session. Project listing/creation and task access are scoped to the authenticated owner.
- GET /api/projects
- POST /api/projects: { "name": "My project", "description": "" }
- POST /api/tasks: { "projectId": "<uuid>", "kind": "build", "payload": {} }
- GET /api/tasks/:id
The Redis/BullMQ worker retains retries and stalled-job recovery. Until studio executors are implemented, it marks tasks blocked with EXECUTOR_NOT_CONFIGURED. This is an initial auth foundation, not production-ready: add rate limiting, email verification/password reset, CSRF controls, audit logging and managed secrets before public launch.

## AI provider connections
Set `ENCRYPTION_KEY` in the root `.env` to a unique random value of at least 32 characters. It is used as the root key for AES-256-GCM encryption of provider API keys. Back it up securely; losing it makes stored credentials unreadable.
Apply `infra/postgres/migrations/003_ai_connections.sql` to an existing database. Fresh databases create this table from the init schema.
- GET /api/ai/connections: list the signed-in user's connections (never returns API keys).
- POST /api/ai/connections: { "provider": "openai|anthropic|google|openai-compatible", "label": "My account", "model": "gpt-4o-mini", "apiKey": "..." , "baseUrl": "https://..." }
- DELETE /api/ai/connections/:id
- POST /api/ai/chat: { "connectionId": "<uuid>", "messages": [{"role":"user","content":"..."}], "projectId": "<optional uuid>" }
Provider keys are encrypted before database storage and are never returned by list endpoints. Chat calls the selected provider directly and enforces a 90-second request timeout. The compatible endpoint uses the OpenAI Chat Completions format. Use only provider endpoints you trust.
