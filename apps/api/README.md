# API, authentication and persistent task queue
## Setup
Copy root .env.example to .env, set strong JWT/database secrets, then run docker compose up --build.
For an existing DB, apply migrations 002, 003, 004 and 005 in that order. Migration 005 creates a rolling last-50-revisions history for each project file and seeds existing files as revision 1. Fresh DBs receive the current init schema.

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
The Redis/BullMQ worker retains retries and stalled-job recovery. AI background tasks use a single attempt to avoid duplicate paid provider requests; code builds/tests use bounded retries. Jobs for Unity/Minecraft/Game have no executor yet and are marked `blocked` without retry loops. AI tasks use the selected owner's encrypted provider connection. Build/test tasks execute multi-file JavaScript (Node 22) or Python 3.12 projects in short-lived isolated containers.
- GET /api/projects/:id/files: list the owner's project source files.
- GET /api/projects/:id/file-versions?path=src/main.js: list the last 50 revisions.
- POST /api/projects/:id/files/restore: { "path": "src/main.js", "revision": 3 } restores a revision by creating a new revision; later revisions are preserved.
- PUT /api/projects/:id/files: { "path": "main.js", "content": "console.log('hello')" } (300 files / 5 MB per project; individual file limit 200 KB).
- POST /api/tasks build/test: { "projectId": "<uuid>", "kind": "build", "payload": { "runtime": "node|python", "entrypoint": "src/main.js" } }. The worker loads saved project files and executes the selected entrypoint. Use relative paths for local imports; sandbox networking is disabled, so npm/pip downloads are not available.
- GET /api/tasks: account-scoped task history including execution result and logs.
Code execution is time-limited to 20 seconds, with 256 MiB memory, one CPU, 64 processes, read-only root filesystem, a small temporary filesystem, dropped Linux capabilities, no-new-privileges and no network. Each execution gets a fresh container with no host mounts; project code cannot access the Docker API. The worker talks only to a private rootless Docker-in-Docker engine on a private Compose network. Docker documents rootless mode as running both daemon and containers inside a user namespace; its rootless-in-Docker pattern still requires a privileged outer container, so deploy the sandbox engine on a dedicated host/VM and limit that host's resources for production. Rootless per-container CPU/memory enforcement depends on host cgroup v2/systemd delegation; verify enforcement on the target host before relying on the configured limits. See https://docs.docker.com/engine/security/rootless/ and https://docs.docker.com/engine/security/rootless/tips/.

For existing databases, migrations 002–005 must be applied in order (005 creates file history). Fresh databases create all tables from the init schema. The execution adapter supports multi-file Node/Python workspaces and local imports. It does not download npm/pip packages (sandbox networking is disabled) and is not yet a full multi-language toolchain, interactive terminal, debugger, Git workspace or web preview. This is not production-ready: separate the sandbox engine onto a dedicated host/VM, verify cgroup enforcement, add audit logs, output streaming, stronger sandboxing (e.g. gVisor/Firecracker), secret management and operational monitoring before public launch.

## AI provider connections
Set `ENCRYPTION_KEY` in the root `.env` to a unique random value of at least 32 characters. It is used as the root key for AES-256-GCM encryption of provider API keys. Back it up securely; losing it makes stored credentials unreadable.
Apply `infra/postgres/migrations/003_ai_connections.sql` to an existing database. Fresh databases create this table from the init schema.
- GET /api/ai/connections: list the signed-in user's connections (never returns API keys).
- POST /api/ai/connections: { "provider": "openai|anthropic|google|openai-compatible", "label": "My account", "model": "gpt-4o-mini", "apiKey": "..." , "baseUrl": "https://..." }
- DELETE /api/ai/connections/:id
- POST /api/ai/chat: { "connectionId": "<uuid>", "messages": [{"role":"user","content":"..."}], "projectId": "<optional uuid>" }
Provider keys are encrypted before database storage and are never returned by list endpoints. Chat calls the selected provider directly and enforces a 90-second request timeout. The compatible endpoint uses the OpenAI Chat Completions format. Use only provider endpoints you trust.
