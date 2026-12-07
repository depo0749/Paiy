# API, authentication and persistent task queue
## Setup
Copy root .env.example to .env, set strong JWT/database secrets, then run docker compose up --build.
The API and worker run from the same compiled Node 26 image. Source code is compiled into `dist/` during the image build; runtime containers do not install npm packages or mount the repository. Rebuild after backend code changes with `docker compose up --build api worker`.

For an existing database, apply migrations `002` through `011` in numeric order. Migration `005` adds file revision history, `006` adds GitHub repository links, `007` adds approval-gated AI proposals, `008` adds task progress/heartbeat/logs, `009` adds AI checkpoints, `010` adds persistent per-project AI conversation history, and `011` adds binary project build artifacts. Fresh databases receive the current init schema.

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
The Redis/BullMQ worker retains retries and stalled-job recovery. Duplicate deliveries use an atomic database claim, so only one worker can execute a task at a time; a running task may be reclaimed only after its heartbeat is stale. Manual retry is restricted to failed tasks, capped at six total attempts and ten manual retries per account per hour. AI background tasks use a single attempt to avoid duplicate paid provider requests; code builds/tests use bounded retries. Unity supports the `validate_scene` persistent worker operation; Game tasks still have no engine executor. Minecraft supports `validate_datapack` and `build_fabric` operations; NeoForge, Paper, server and client operations are not implemented. AI tasks use the selected owner's encrypted provider connection. Build/test tasks execute multi-file JavaScript (Node 22) or Python 3.12 projects in short-lived isolated containers. Minecraft datapack validation runs in the same persistent BullMQ worker, so it continues after the browser or desktop client closes.
- GET /api/projects/:id/chat: load the project's last 200 persisted chat messages.
- POST /api/projects/:id/chat/messages: { "role": "user|assistant", "content": "...", "connectionId": "optional owned AI connection UUID" } saves a project chat message. Project chat is shared across the user's devices; queued AI task prompts and completed AI results are linked to the same conversation.
- GET /api/projects/:id/files: list the owner's project source files.
- GET /api/projects/:id/file-versions?path=src/main.js: list the last 50 revisions.
- POST /api/projects/:id/files/restore: { "path": "src/main.js", "revision": 3 } restores a revision by creating a new revision; later revisions are preserved.
- PUT /api/projects/:id/files: { "path": "main.js", "content": "console.log('hello')" } (300 files / 5 MB per project; individual file limit 200 KB).
- POST /api/tasks build/test: { "projectId": "<uuid>", "kind": "build", "payload": { "runtime": "node|python", "entrypoint": "src/main.js" } }. The worker loads saved project files and executes the selected entrypoint. Use relative paths for local imports; sandbox networking is disabled, so npm/pip downloads are not available.
- GET /api/tasks: account-scoped task history including execution result and logs.
Code execution is time-limited to 20 seconds, with 256 MiB memory, one CPU, 64 processes, non-root `65534:65534` user, a disposable writable container layer, size-limited tmpfs for `/workspace` and `/tmp`, dropped Linux capabilities, no-new-privileges and no network. A read-only rootfs is not enabled because Docker's archive upload API rejects copying project files into it; the short-lived container is removed after execution. Each execution gets a fresh container with no host mounts; project code cannot access the Docker API. The worker talks only to a Docker engine over an isolated control network. Local Compose defaults to rootless Docker-in-Docker; the GitHub-hosted CI workflow overrides that image to rootful DinD because its runner blocks nested rootless user namespaces. The engine has a separate egress-only network for pulling the two runtime images; project containers are created with NetworkMode=none. The daemon is exposed on TCP 2375 only inside the private control network, and the API service is not attached to that network. Docker documents rootless mode as running both daemon and containers inside a user namespace; its rootless-in-Docker pattern still requires a privileged outer container, so deploy the sandbox engine on a dedicated host/VM and limit that host's resources for production. Rootless per-container CPU/memory enforcement depends on host cgroup v2/systemd delegation; verify enforcement on the target host before relying on the configured limits. See https://docs.docker.com/engine/security/rootless/ and https://docs.docker.com/engine/security/rootless/tips/.

The execution adapter supports multi-file Node/Python workspaces and local imports. The IDE includes a locally bundled Monaco editor with language syntax highlighting and Ctrl+S / Ctrl+Enter shortcuts. It does not download npm/pip packages (sandbox networking is disabled) and is not yet a full multi-language toolchain, interactive terminal, debugger, Git workspace or web preview. This is not production-ready: separate the sandbox engine onto a dedicated host/VM, verify cgroup enforcement, add audit logs, output streaming, stronger sandboxing (e.g. gVisor/Firecracker), secret management and operational monitoring before public launch.

## Minecraft Studio: managed Fabric 26.3 mod build

- POST /api/projects/:id/minecraft/fabric with { "name": "Paiy Adventure", "modId": "paiy_adventure", "description": "Adventure mod", "swordMaterial": "NETHERITE", "swordAttackDamage": 5.5, "swordAttackSpeed": -2.1, "swordDurability": 2500 } creates a versioned project tree under `minecraft/fabric/paiy_adventure`. The four sword fields are optional; defaults are DIAMOND, 3, -2.4 and material-default durability. For an existing project, update `src/main/resources/paiy/fabric-sword.json` and queue another build to apply new settings.
- The current managed profile is Minecraft Java 26.3, Java 25, Fabric Loader 0.20.1, Fabric Loom 1.19-SNAPSHOT and Fabric API 0.169.0+26.3. The starter template registers a configurable Paiy sword in the Combat creative tab and adds its item definition, handheld model, English display name and 16×16 PNG texture. Sword parameters are stored in `src/main/resources/paiy/fabric-sword.json`; the managed build validates this file and regenerates the registered Java item class from it.
- POST /api/tasks with { "projectId": "<uuid>", "kind": "minecraft", "payload": { "operation": "build_fabric", "modRoot": "minecraft/fabric/paiy_adventure" } } queues a persistent Gradle build.
- A successful task result contains an `artifact` object. Download the binary JAR using GET /api/tasks/:id/artifacts/:artifactId. Artifacts are stored in the project artifact table, separate from text source files.
- The builder uses the pinned `gradle:9.9.3-jdk25-noble` image. It creates a temporary resource-limited container and fetches Gradle/Fabric dependencies. To avoid executing arbitrary project build code, the managed build replaces project Gradle scripts with server-owned settings/build files and copies only Java source files and resources. Project `build.gradle`, `buildSrc`, custom Gradle init scripts and annotation processors are not run. Small PNG textures are stored in the text workspace as Base64 sidecar files (`.png.b64`); the server validates the PNG signature/dimensions, converts them to binary files and packages them at the expected asset path.
- The managed build compiles and packages the mod, including the starter sword's class and texture/model assets; it does not launch Minecraft, execute the mod, run user tests or connect to a Minecraft test world. The produced JAR still requires a compatible Fabric client/server to verify in-game behavior.

The Gradle build container needs outbound access to dependency repositories. User Java source is compiled with annotation processing disabled and is not run by this build task. This is a bounded first build adapter, not the final isolated game test server requested by the specification.

## Minecraft Studio: Java 26.3 Resource Pack

- POST /api/projects/:id/minecraft/resource-pack with { "name": "Paiy Sword Resources", "namespace": "paiy_adventure", "description": "Texture and model overrides" } creates a versioned project under `minecraft/resourcepacks/paiy_adventure_resourcepack`.
- The template targets Minecraft Java 26.3 / resource pack format 97.1, as published in Mojang's 26.3 release notes.
- Generated assets include `pack.mcmeta`, `assets/<namespace>/items/paiy_sword.json`, a handheld item model, `lang/en_us.json` and a 16×16 PNG sword texture. The texture is stored in project text files as a `.png.b64` sidecar and decoded to binary during export.
- POST /api/tasks with { "projectId": "<uuid>", "kind": "minecraft", "payload": { "operation": "validate_resource_pack", "packRoot": "minecraft/resourcepacks/paiy_adventure_resourcepack" } } queues persistent static validation.
- GET /api/projects/:id/minecraft/resource-pack/export?packRoot=minecraft%2Fresourcepacks%2Fpaiy_adventure_resourcepack returns a ZIP with `pack.mcmeta` at its root after validation succeeds.

Validation checks the resource-pack format, JSON item/model definitions, item translation, path safety and PNG signature/dimensions. The export is a resource-pack archive, not a gameplay test; installing it with the corresponding Fabric mod/client is still needed to inspect the rendered item in Minecraft.

## Minecraft Studio: Java datapack workflow

Minecraft Studio supports Java datapacks, bounded layered-grid map plans, Resource Packs, and a Fabric 26.3 mod build/test path. For a layered map, the platform can also start an isolated temporary server/client after explicit EULA consent and verify one generated block in the actual game world; this does not provide a graphical client stream or a general-purpose world editor.

- POST /api/projects/:id/minecraft/datapack with { "name": "Paiy Adventure", "namespace": "paiy_adventure", "description": "Adventure datapack", "targetVersion": "26.3", "dataPackFormat": "121.0" } creates a starter pack in the selected owned project. The current UI defaults to Minecraft Java 26.3 / data pack format 121.0; when targeting another release, select its matching data pack format explicitly.
- Generated files include pack.mcmeta, namespace load/tick/hello functions, minecraft load/tick function tags and a README. Each file is stored through the normal versioned project-file path.
- POST /api/tasks with { "projectId": "<uuid>", "kind": "minecraft", "payload": { "operation": "validate_datapack", "packRoot": "datapacks/paiy_adventure_datapack" } } queues a persistent worker check.
- GET /api/projects/:id/minecraft/datapack/export?packRoot=datapacks%2Fpaiy_adventure_datapack returns a ZIP only after server-side validation succeeds. The ZIP has pack.mcmeta at its root so it can be installed as a data pack.
- Validation checks pack metadata/format range, JSON syntax, function tag values and references to namespaced functions, path safety and slash-prefixed mcfunction commands.

The datapack validation is static. It does not prove that every command is compatible with the selected Minecraft release and does not load the pack in a real world. The following remain separate work: NeoForge mod compilation, Paper plugin pipeline, general schematic/world editing, NPC/boss behavior, richer item authoring, graphical Minecraft client streaming, and broader gameplay/performance capture. Fabric 26.3 mod builds and isolated mod tests are implemented separately; the map test checks a single target block using a headless client.



## 3D Studio: Unity scene project starter

- POST /api/projects/:id/unity/scene accepts a slug, sceneName and 1–80 bounded GameObjects. Supported primitives are Cube, Sphere, Capsule, Cylinder, Plane, Light and Camera; object IDs must be unique. Position, rotation and scale are finite and range-limited; color is a six-digit hex value.
- The endpoint stores a Unity 2022.3.62f1 project starter under `unity/<slug>` using the normal project file revision system. It contains `Assets/Paiy/scene.json`, `Assets/Editor/PaiySceneImporter.cs`, `Packages/manifest.json`, `ProjectSettings/ProjectVersion.txt` and a README.
- Open the exported project folder in Unity Hub. After it opens, select **Paiy → Import Scene JSON & Save Scene**. The generated Editor importer creates Unity primitive GameObjects and saves `Assets/Scenes/PaiyScene.unity`.
- POST /api/tasks with `{ "projectId": "<uuid>", "kind": "unity", "payload": { "operation": "validate_scene", "root": "unity/main-scene" } }` queues persistent worker validation for the JSON manifest, object transforms, supported primitives, required project files, importer source and editor version.
- GET /api/projects/:id/unity/export?root=unity%2Fmain-scene exports the validated project files as a TAR archive with paths relative to the Unity project root.
- The 3D Studio browser viewport is a lightweight isometric SVG preview. It does not execute the Unity engine, physics, scripts, lighting, animation or Play Mode. Unity Editor batchmode/build/playback, C# script compilation, GPU workers, imported 3D assets and a live Unity view stream are still future integrations.

## Minecraft Studio: layered map plans and real-world verification

- POST /api/projects/:id/minecraft/map accepts a map name/namespace, Minecraft target version/pack format, a palette map (single uppercase/digit symbols to minecraft: block IDs), and newline-separated grid layers. A blank line separates height layers; all layers must share the same width/depth. Maximum size is 32×32 cells, eight layers and 12 palette entries. A dot (.) leaves a world cell unchanged. The Game Studio UI also provides an isometric voxel preview; clicking a cell and choosing its layer/block edits the same grid data before datapack generation.
- The generator stores pack.mcmeta, the map manifest, README and bounded fill ... replace build/clear functions as normal versioned project files. Build commands are run relative to the test player's position, offset +X/+Z; the first layer occupies the block under the player's feet and subsequent layers rise vertically.
- POST /api/tasks with kind=minecraft and payload { operation: validate_map, packRoot: datapacks/paiy_map_map_datapack } queues static validation of the manifest and every build/clear command.
- GET /api/projects/:id/minecraft/map/export?packRoot=<encoded path> returns a datapack ZIP only after static validation.
- POST /api/tasks with kind=minecraft and payload { operation: test_map, packRoot: datapacks/paiy_map_map_datapack, eulaAccepted: true } requires explicit EULA consent. The persistent worker creates a temporary Fabric 26.3 world, installs the generated datapack, starts a private server and a compatible headless client, executes the map function as its isolated operator test account, and checks the expected block at the manifest probe coordinate. Detailed server/client logs and the result are saved as a JSON artifact; temporary containers, network and volumes are removed afterward.

The map planner is intentionally a bounded starter: it creates new flat grid-based structures, not arbitrary 3D terrain, biomes, heightmaps, existing-world edits, schematic imports, freeform selection/rotation, or a streamed graphical Minecraft client. The block probe verifies one known cell plus server/client startup; it is not a full gameplay, physics, performance or every-block verification.
The CI workflow creates a datapack, queues the persistent validation task, checks the completed result, downloads the ZIP and tests the archive contents. This is an API/worker integration test, not a real game-client test.

## Error Center: approval-gated AI repair proposals
- POST /api/projects/:id/error-proposals: { "taskId": "<failed build/test task UUID>", "connectionIds": ["<owned AI connection UUID>", "..."] }. Accepts one to five owned AI connections and runs them concurrently in independent requests against the same bounded error/source context. Each valid response becomes a separate approval-gated proposal; a failed or invalid agent does not discard another agent's valid result. The legacy singular `connectionId` field remains accepted. For safety, AI receives full content only for up to five existing source files no larger than 3.5 KB each; agents cannot create/delete files or install packages. A user may receive an empty/invalid proposal when relevant files are outside this bounded context.
- GET /api/projects/:id/error-proposals: list recent proposals with before/after file contents and status.
- POST /api/projects/:id/error-proposals/:proposalId/reject: reject a pending proposal.
- POST /api/projects/:id/error-proposals/:proposalId/approve: atomically apply the proposed files and write new file revisions. The API compares every current file to the saved before-image; if any file changed since proposal generation, it marks the proposal stale and returns 409 without applying any changes. A user should run build/test again after approval.
Proposal generation is limited to five individual AI proposals per account per hour. The response includes an individual status for each AI connection and metadata identifying the model that produced each proposal. This is not branch-based yet: approval applies to the project workspace with revision history, and no automatic test run/audit log is generated by approval itself.

## Multi-agent AI workflows
For background AI work, POST `/api/tasks` with `kind: "ai"` and a payload of `{ "connectionIds": ["<uuid>", "..."], "mode": "single|parallel|compare|team", "messages": [{ "role": "user", "content": "..." }] }`. One to five unique connections belonging to the signed-in account are accepted. Single requires one agent; compare/team require at least two. Parallel agents answer independently; compare adds an evaluator pass; team uses the first agent as planner/synthesizer and the remaining agents as contributors. Each AI task is configured for a single BullMQ attempt to avoid accidental repeat provider charges. Results are persisted in the task result JSON. This orchestration currently returns plans/recommendations; it does not edit project files, create branches or merge agent work.

## GitHub repository access
GitHub sign-in is separate from repository authorization. To connect a repository account, start `GET /api/github/connect` while signed in; the separate OAuth flow requests the `repo` scope. Use:
- GET /api/github/accounts and DELETE /api/github/accounts/:id
- GET /api/github/repositories?accountId=<uuid>&page=1
- POST /api/github/repositories/import with `{ "accountId": "<uuid>", "repository": "owner/repo", "projectName": "Optional" }`
- POST /api/github/projects/:id/push with `{ "message": "Update from DEV PLATFORM" }`
Import handles up to 300 text files, 5 MB total and 200 KB per file; it skips binary and unsupported paths. Push creates a Git commit and updates the selected branch; it does not yet delete remote files that are absent locally or resolve merge conflicts. The OAuth token is encrypted at rest with `ENCRYPTION_KEY`.

## AI provider connections
Set `ENCRYPTION_KEY` in the root `.env` to a unique random value of at least 32 characters. It is used as the root key for AES-256-GCM encryption of provider API keys. Back it up securely; losing it makes stored credentials unreadable.
Migration `003_ai_connections.sql` is included in the ordered migration sequence above; fresh databases create this table from the init schema.
- GET /api/ai/connections: list the signed-in user's connections (never returns API keys).
- POST /api/ai/connections: { "provider": "openai|anthropic|google|openai-compatible", "label": "My account", "model": "gpt-4o-mini", "apiKey": "..." , "baseUrl": "https://..." }
- DELETE /api/ai/connections/:id
- POST /api/ai/chat: { "connectionId": "<uuid>", "messages": [{"role":"user","content":"..."}], "projectId": "<optional uuid>" }
Provider keys are encrypted before database storage and are never returned by list endpoints. Chat calls the selected provider directly and enforces a 90-second request timeout. The compatible endpoint uses the OpenAI Chat Completions format. Use only provider endpoints you trust.

## GitHub repository authorization (separate from login)
GitHub login only requests `read:user user:email`; linking a repository account is a separate user-initiated OAuth flow and asks GitHub for the broad `repo` scope (read/write access to repositories the user authorizes). Configure the same OAuth App callback as `GITHUB_CALLBACK_URL`, pointing to `/api/auth/github/callback`.
- GET /api/github/connect: start the authenticated repository-account connection flow.
- GET /api/github/accounts: list linked account metadata (never returns access tokens).
- DELETE /api/github/accounts/:id: remove the local encrypted token and attempt remote OAuth grant revocation. The response includes `remoteRevoked`; if false, remove the app from GitHub Settings → Applications.
- GET /api/github/repositories?accountId=<uuid>&page=1: list repositories visible to a linked account (100 per page, up to page 10).
- POST /api/github/repositories/import: { "accountId": "<uuid>", "repository": "owner/repo", "projectName": "Optional project name" }. Imports up to 300 text files / 5 MB total / 200 KB per file, skips binaries and unsupported paths, and records the source branch and commit SHA.
- POST /api/github/projects/:id/push: { "message": "Update from DEV PLATFORM" }. Creates Git blobs/tree/commit and fast-forward updates the linked branch. Existing remote files not present locally are not deleted; deletion synchronization and conflict resolution are not implemented yet.
All API routes are session-scoped. The connection state is single-use, stored in Redis, bound to an HttpOnly callback cookie and the active platform user. The repository token is encrypted using the platform's AES-256-GCM secret key; back up `ENCRYPTION_KEY` or stored GitHub/AI tokens cannot be decrypted.
