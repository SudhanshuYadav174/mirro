# Mirro — collaborative whiteboard

An original, responsive whiteboard built for the Full Stack Developer (Scale) Round 2 challenge. Mirro combines an infinite canvas, real-time CRDT collaboration, offline editing, role-based access, history, and an async facilitator.

## Quick start

Requires Node.js **22.13+** and npm.

```bash
npm ci
npm run build
# Linux/macOS
EVAL_ENABLED=true npm start
# PowerShell: $env:EVAL_ENABLED="true"; npm start
```

Open http://localhost:3000. Choose **Try the live whiteboard** to generate a private guest workspace or register with an email and password. To create a second collaborator, select **Share**, generate an editor link, and open it in a separate incognito browser.

Development: `npm run dev` starts Express on 3000 and Vite on 5173. Production uses a single origin for HTTP and WebSocket. The backend runs a separate asynchronous worker thread. Data is stored under `DATA_DIR` (default `./data`).

## Features

| Brief | Implementation |
| --- | --- |
| M1 Auth & workspaces | Salted scrypt password hashes, random bearer sessions stored as hashes; workspaces, boards, board members, editor/commenter/viewer share links; server checks every REST mutation and WebSocket update |
| M2 Canvas | Infinite pan/zoom, sticky, rectangle, ellipse, text, frame, connector; multi-select, move, resize, edit, color, duplicate/delete; Yjs UndoManager per editor |
| M3 Realtime | Yjs nested field maps; authenticated WebSocket state-vector exchange, updates, live names/cursors/selections; IndexedDB local replica and reconnect merge |
| M4 Persistence & history | SQLite WAL, append-only Yjs updates, compacted snapshots, automatic/manual checkpoints and non-destructive restore |
| M5 Comments | Object threads, replies, resolve, @mentions, notifications |
| M6 AI facilitator | Durable async jobs; clustering, editable diagrams with attached connectors, summary/action items; AI output committed in a single Yjs transaction; shared undoable AI updates |
| G1/G2 | SVG/PNG/PDF exports; retro and journey templates; viewport culling, simplified low-zoom rendering, compact minimap |
| Bonus | Voice-to-sticky via browser SpeechRecognition where supported; AI design critique posts object comments |

**Important scope:** the application is packaged for a single sync instance. Multi-instance Redis is not implemented. The worker uses an optional model API; without a key, it uses a local deterministic NLP/diagram engine rather than a remote LLM. Voice support depends on the browser and microphone permission.

## Architecture

```mermaid
flowchart LR
  A[React SVG canvas] <-->|WebSocket: Yjs updates, state vectors and presence| S[Realtime sync service]
  A <-->|Bearer-authenticated REST| P[Express API service]
  A <--> I[(IndexedDB replica)]
  P --> S
  S --> D[(SQLite WAL: snapshots and incremental updates)]
  P --> D
  P --> Q[Durable AI job queue]
  Q --> W[Independent worker thread]
  W -->|Structured AI result| S
  S -->|One CRDT transaction| A
```

The HTTP API and realtime transport share a canonical in-memory Y.Doc per board so evaluation API changes and browser changes cannot diverge. SQLite persists board metadata, memberships, comments, jobs, incremental updates, compacted snapshots and versions. The React client, API/realtime modules, storage and independent AI worker have distinct responsibilities; they are packaged into one deployable Node service to avoid cross-origin and coordination complexity.

### Conflict resolution

Each board contains a Y.Map called `objects`. Each object ID maps to another Y.Map, whose fields are independent CRDT values. Clients exchanging updates concurrently to different fields merge automatically. If two users write the same field, Yjs chooses a deterministic winner using its item ordering, not a server wall-clock timestamp. Updates are commutative and idempotent. A local IndexedDB replica survives offline periods, and the server state vector lets the client send exactly what the server lacks on reconnect. Presence is ephemeral, never persisted into the document.

### Persistence

On each accepted Yjs update, the server appends binary bytes to `updates` with a monotonic sequence. Every 150 updates the server writes one encoded snapshot and removes the covered update prefix in a single SQLite transaction. Opening a cold board replays the latest snapshot plus only remaining incremental updates. User checkpoints and automatic versions are immutable binary snapshots. Restore does **not** replace the Y.Doc; it takes a checkpoint, diffs the saved object set into the live document in one transaction, and broadcasts the result.

### AI and undo

API returns HTTP 202 with a job ID. Job rows are persisted with queued/running/done/failed status and progress. An independent worker thread generates structured output; the server validates object IDs, constructs normal Y.Map shapes/connectors, and commits the result in one transaction tagged `ai`. Every connected editor applies that update with a tracked AI origin; the Yjs UndoManager records it as a separate action. Local, remote-human, and AI origins are distinct. An editor's ordinary Undo reverses their own changes, not other users' ordinary edits; connected editors can also undo a shared AI transaction, which synchronizes like any other edit. Offline/reopened clients receive the current state; their earlier local UndoManager history is not persisted across reloads. Version history provides durable restore.

The worker runs without any external API key using local lexical theme clustering, prompt-based structured graph generation, summary and action extraction. For model-backed generation set **OPENAI_API_KEY** and optionally **OPENAI_MODEL** in the host environment (never in the repository or browser). It falls back locally if the request fails. A compatible provider can be configured via `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`.

## Evaluation hooks (exact brief)

Enable only for the competition deployment: `EVAL_ENABLED=true`.

```bash
curl -X POST http://localhost:3000/api/eval/session -H 'Content-Type: application/json' -d '{}'
```

Response: `{"board_id":"...","owner_token":"...","editor_token":"...","commenter_token":"...","viewer_token":"..."}`.

Open a board with any evaluation token:

```text
http://localhost:3000/board/BOARD_ID?token=TOKEN
```

In the deployed URL replace localhost with your live domain. The client validates the token, then removes it from the address bar and retains the session locally. Both `/board/:id` and `/boards/:id` work.

```bash
curl http://localhost:3000/api/boards/BOARD_ID/objects -H 'Authorization: Bearer TOKEN'
curl -X POST http://localhost:3000/api/boards/BOARD_ID/objects \
  -H 'Authorization: Bearer OWNER_OR_EDITOR_TOKEN' -H 'Content-Type: application/json' \
  -d '{"type":"sticky","x":100,"y":100,"w":175,"h":145,"text":"Improve search"}'
curl -X PATCH http://localhost:3000/api/boards/BOARD_ID/objects/OBJECT_ID \
  -H 'Authorization: Bearer EDITOR_TOKEN' -H 'Content-Type: application/json' \
  -d '{"text":"Updated live","x":240}'
```

REST create/patch go through the **same Y.Doc** and immediately broadcast to all authorized browser replicas. Viewer and commenter receive HTTP 403 for object writes. Commenter can post comments; viewer cannot mutate history, AI or comments.

## Tests

```bash
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Optional `CHROMIUM_PATH=/path/to/chromium` for an already installed browser. `SCREENSHOT_DIR=/tmp/mirro-qa` saves reference screenshots. Integration tests cover 10 editing connections, concurrent field updates, API/browser sync, forged viewer edits, offline reconnect, history restore, role links, comments, all facilitator jobs, 2,000 objects, compaction, and durable restart. Browser tests cover six separate Chromium contexts, actual editor UI, AI undo/redo, offline mode, viewer mobile UI and initial rendering performance.

Verified locally on Dec 26: 10 simultaneous editing connections, six independent Chromium browser contexts, shared AI undo by a second editor, and a 2,000-object browser initial load below 2 seconds. These are local measurements, not a promise about hosting cold starts or network latency.

See [walkthrough notes](docs/WALKTHROUGH.md) and [deployment](docs/DEPLOY.md).

## Submission documentation and test identities

- Public live demo: https://mirro-whiteboard-aby0.onrender.com/
- [Architecture diagram, data model and trade-offs](ARCHITECTURE.md)
- [.env.example](.env.example): copy to .env for local configuration. The model key is optional and deliberately blank.
- No fixed public password is required. The guest demo creates a fresh owner account; `POST /api/eval/session` creates isolated owner, editor, commenter and viewer test identities with bearer tokens. Use those tokens in the board URL documented above, or create a registered test account through the UI.
- The Render Free instance has cold starts and ephemeral filesystem storage. The PostgreSQL journal upgrade makes the filesystem reconstructible when DATABASE_URL is configured; a plain standalone SQLite deployment still requires a persistent disk. The service is intended to remain deployed for judging, but hosting uptime is not guaranteed.

## AI usage log

- ChatGPT/Codex assisted with the original implementation, including architecture, React/SVG canvas, CRDT synchronization, offline handling, authentication and permissions, persistence, comments, facilitator worker, styling, documentation and test code.
- AI-assisted review and debugging included build errors, role enforcement, concurrent/offline synchronization checks, restore/undo behavior, mobile/tablet interaction and export testing; jsPDF was upgraded after a dependency audit and the full test suites rerun.
- AI assisted with deployment configuration, live smoke testing and submission documentation. The submitted source records the implementation and known trade-offs; measured test results are in [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md).
- At runtime, Mirro's AI facilitator currently uses a deterministic local processor, with optional environment-configured model API support. No model API key is required for the live demo.
- The entrant should review and understand these implementations before making the competition's personal code-understanding declaration.

## Durable free-tier hosting and email verification (upgrade)

Set `DATABASE_URL` to a private PostgreSQL connection string from the dedicated Neon project. The app retains SQLite as a fast local read model while PostgreSQL holds the durable ordered SQL journal and complete checkpoints. Mutating HTTP responses and realtime acknowledgments wait for the remote commit; startup reconstructs the SQLite file using the latest checkpoint and journal. The new process fences the previous writer during a redeploy. A failed remote commit produces a retryable error, not a false success. An already lost ephemeral disk cannot be reconstructed retroactively.

To enable verified sign-up, set `NEON_AUTH_BASE_URL` and `MIRRO_ORIGIN` to the configured trusted application origin. Neon Managed Better Auth must require email verification using OTP codes. Users enter the emailed code before Mirro issues its bearer session. Existing users from the old local auth mode must register with the managed service and verify their email; their existing Mirro identity is linked only after verification when its database state is still available. Competition demo/eval sessions remain available without email. Empty config keeps the standalone SQLite/password development mode.

Free tiers have storage, compute and email limits; they do not guarantee always-on service. Never commit the connection string or authentication secrets. See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/DEPLOY.md](docs/DEPLOY.md).
