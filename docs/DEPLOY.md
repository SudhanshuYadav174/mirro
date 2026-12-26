# Deployment

Mirro needs a real Node server with WebSockets. GitHub Pages or a static-only frontend host will not satisfy the evaluation requirements.

## Render (recommended quick deployment)

1. Sign in at https://dashboard.render.com/ with GitHub. Create a **Web Service** and connect the public repository.
2. Set the following:
   - Name: mirro-whiteboard (or any available name)
   - Branch: main
   - Runtime: Node
   - Build: `npm ci --include=dev && npm run build`
   - Start: `npm start`
   - Health check: `/api/health`
   - Node version environment variable `NODE_VERSION=22.16.0`
   - `EVAL_ENABLED=true` (mandatory for the automated judges)
   - `DATA_DIR=./data` for the free initial demo.
3. Deploy. The dashboard will show your actual HTTPS URL after the build is successful.
4. **Persistence recommendation:** Render Free does not support persistent disks and can restart or sleep. For a paid-host alternative without idle cold starts, choose a paid instance only if you approve the cost; add a persistent disk mounted at `/var/data` and set `DATA_DIR=/var/data`. Do this before creating boards. The SQLite database, WAL and checkpoints will then remain across restarts and deployments.
5. Optionally set `OPENAI_API_KEY` and `OPENAI_MODEL` as secret environment variables (or configure a compatible provider). Do not commit or share the key.
6. Visit the live URL and verify `/api/health` returns JSON. Make an evaluation session using curl, then open the same board in two incognito windows using two tokens. Test sticky creation, cursor movement, offline merge, AI job, and history restore. Submit only the verified URL and GitHub repository.

The included `render.yaml` is a no-paid-resource blueprint; it deliberately uses the free plan. It can be used instead of manually entering the build settings. Configure the Neon journal below for free cloud durability, or add a disk separately if you choose a durable paid plan.

## Portable persistent deployment

Any VM or Docker host supporting HTTPS/WSS works:

```bash
docker compose up --build -d
```

The named Docker volume `mirro-data` persists SQLite state between container restarts. Terminate TLS with the host/reverse proxy and forward WebSocket upgrades to port 3000. Make `EVAL_ENABLED=true` in the competition configuration, then turn it off after judging.

## Verification checklist

- [ ] Live HTTPS URL returns the Mirro homepage, not a host error.
- [ ] /api/health returns ok.
- [ ] POST /api/eval/session returns all five required keys.
- [ ] Objects created via the REST hook appear in multiple browsers.
- [ ] Editor edits synchronize; commenter/viewer cannot write canvas objects.
- [ ] Offline browser edits merge after reconnect.
- [ ] History checkpoint and restore work.
- [ ] All three required AI jobs complete and appear as editable objects.
- [ ] Shape creation/resize, undo/redo, comments and sharing work on the deployment.
- [ ] Repo is public and no secrets are committed.

## Free persistent upgrade on the same Render URL

Create a free Neon PostgreSQL project dedicated to Mirro. In the existing Render service (do not create a new service), set these environment variables privately:
- DATABASE_URL: pooled PostgreSQL URL with TLS certificate verification.
- NEON_AUTH_BASE_URL: your branch's Managed Better Auth base URL.
- MIRRO_ORIGIN: the exact submitted HTTPS origin (no trailing slash).
- EVAL_ENABLED: keep true for the competition.

Enable email/password, require verification at signup, use OTP verification codes on the Neon Auth configuration, and add the Render origin to trusted domains. Neon shared email is suitable for testing and limited small-scale use; dedicated SMTP is recommended for production. The server will restore data before it begins accepting traffic and the health endpoint reports `sqlite+postgres-journal` and emailVerification true when configured. Test both a newly verified real email identity and a restart using a fresh filesystem; free Render cold starts are still possible.
