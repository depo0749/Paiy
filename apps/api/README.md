# API and persistent task queue

This is the first backend foundation, not the finished platform.

## Start locally

1. Copy `.env.example` to `.env` and replace both secrets.
2. Start infrastructure: `docker compose up -d postgres redis`.
3. From `apps/api`, run `npm install`, then `npm run dev` in one terminal and `npm run worker` in another.
4. Health check: `GET http://localhost:4000/health`.

Or run the complete local stack with `docker compose up`. Docker Compose mounts the source and installs API dependencies in its containers.

## API

All `/api/*` routes require `Authorization: Bearer <API_TOKEN>`.

- `GET /health` — PostgreSQL and Redis health.
- `GET /api/projects` — list projects.
- `POST /api/projects` — create a project: `{ "name": "My project", "description": "" }`.
- `POST /api/tasks` — enqueue a durable task: `{ "projectId": "<uuid>", "kind": "build", "payload": {} }`.
- `GET /api/tasks/:id` — inspect task state and result.

The queue uses Redis persistence, retry/backoff and stalled-job recovery. PostgreSQL stores the durable project/task record. The current worker intentionally marks jobs as `blocked` with `EXECUTOR_NOT_CONFIGURED`: real AI, build, Unity, Minecraft and game executors are not implemented yet. The static API token is a development gate, not user authentication or multi-tenant authorization. Do not expose this stack publicly until OAuth/local accounts, per-user authorization, secret management, rate limits and isolated execution sandboxes are implemented.