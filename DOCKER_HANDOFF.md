# Docker handoff: The Journalism

This brief gives an external AI or developer the project context needed to add Docker support. Read the existing source and environment examples before implementing; this document describes the current layout and known behavior, and should not override what the code actually does.

## Project overview

The Journalism is a news publishing platform made up of four JavaScript applications in this repository:

| Directory | Role | Runtime / default port |
| --- | --- | --- |
| `backend/` | Fastify API, MongoDB models, authentication, publishing workflows, scheduled jobs, Socket.IO | Node.js 20+, port 5000 |
| `client/` | Public news website, Next.js App Router | Node.js, port 3010 |
| `admin/` | Editorial/admin dashboard, React + Vite | Vite development default 5173; production build is static assets |
| `img/` | Express media service for image/video upload and processing; uses Sharp and FFmpeg | Node.js, port 8000 |

The apps have independent `package.json` files and lockfiles. The backend and media service use ES modules. Do not assume this is a single npm workspace. Root `readme.md` currently contains no useful project instructions.

## Architecture and connections

- Browser users access the Next.js public client and the Vite admin UI.
- The Next.js server calls the backend API using `SERVER_API_URL`; its default is `http://localhost:5000/api/v1`. In a Compose network, the client container must use the backend service DNS name and internal port, such as `http://backend:5000/api/v1`.
- The admin frontend must be inspected for its API base URL and build-time environment behavior. Browser-side requests need a URL reachable from the user's browser, not a Compose-only hostname. Configure this deliberately for local and deployed use.
- The backend connects to MongoDB using `MONGO_URL` and can use external providers/services (for example Firebase, YouTube, mail, object storage, or a media server) depending on environment variables and enabled features.
- Backend upload routes and the media server are related but not necessarily one uniform upload path. Inspect actual API/controller configuration before wiring the admin and backend to `img`.
- The media service creates `img/uploads/` subdirectories for original videos, processed videos, and deletion queue. These need persistent storage if local media is expected to survive container recreation.
- Backend video processing uses `backend/service/video/worker.js`. `backend/index.js` starts it inline only when `VIDEO_WORKER_INLINE=true`. `backend/worker.js` is an optional separate worker process and connects to the same MongoDB; its comment says it must share the machine/filesystem containing `VIDEO_QUEUE_DIR`. If separate containers process local files, mount the same queue/media volume into both.
- The backend starts scheduled publishing, YouTube sync/webhook logic, featured expiry, and log cleanup. Avoid accidentally starting duplicate schedulers if deploying multiple backend replicas.

## Existing commands

### Backend

`backend/package.json` scripts:

- `npm run dev` — `nodemon index.js`
- `npm start` — `node index.js`
- `npm test` — Node test runner

Backend requires Node.js 20 or later. It listens on `PORT` (default 5000), binding to `HOST` (default `0.0.0.0`).

### Public client

`client/package.json` scripts:

- `npm run dev` — Next dev server on 3010
- `npm run build` — production build
- `npm start` — production Next server on 3010
- `npm run lint` — ESLint

### Admin

`admin/package.json` scripts:

- `npm run dev` — Vite dev server
- `npm run build` — static production build
- `npm run preview` — preview built assets
- `npm run lint` — ESLint
- `npm test` — Vitest

### Media service

`img/package.json` scripts:

- `npm run dev` — nodemon index.js
- `npm start` — node index.js

The service defaults to port 8000 and uses `@ffmpeg-installer/ffmpeg`; check its platform support when selecting the Docker base image/architecture. It processes potentially large uploads (`express.json` limit is 110 MB and backend has `MAX_VIDEO_MB=300` in its example configuration), so set appropriate proxy/body limits and writable disk space.

## Environment and secrets

Environment examples exist at `backend/.env.example`; inspect each app's `.env`/`.env.example` locally to discover its actual configuration without copying secret values into Docker files or this handoff. Never bake `.env` files, credentials, private keys, or production secrets into images. Add a root `.dockerignore` and ensure it excludes `.git`, dependency folders, build outputs, local env files, logs, and uploads as appropriate.

Known backend settings from its example:

- `PORT=5000`, `HOST=0.0.0.0`
- `MONGO_URL` (currently an example localhost MongoDB URL; use Compose service DNS if MongoDB is containerized)
- token secrets and expiry settings
- `FRONTEND_URL`, `FRONTEND_URL_PROD`, `ADMIN_URL` for origin/CORS behavior
- `IMG_URL` for media service integration
- `SITE_URL` and related SEO/sitemap options
- `VIDEO_WORKER_INLINE`, `VIDEO_STORAGE_PROVIDER`, `MAX_VIDEO_MB`
- `YT_AUTO_SYNC`, YouTube credentials, Firebase service account, SMTP/mail values, and other optional integrations
- `REDIS_URL` is optional; comments say the backend has an in-memory cache when unset. Redis package/integration availability should be checked before adding a Redis service.

Use container-to-container hostnames for server-side connections and browser-reachable origins for browser-side URLs. Do not put secrets in `NEXT_PUBLIC_*` or Vite `VITE_*` variables because those are exposed to the browser. Confirm whether each frontend variable is read at build time or runtime before designing image promotion between environments.

## Docker implementation goals

Create a maintainable setup suitable for local development and production. Likely deliverables are:

1. A Dockerfile for `backend/`.
2. A Dockerfile for `client/` using a multi-stage production build and the correct Next.js standalone/static strategy after checking `next.config.mjs`.
3. A Dockerfile for `admin/` that builds the Vite app and serves static files with a small web server, including SPA fallback behavior if required by its routes.
4. A Dockerfile for `img/` that supports Sharp and FFmpeg on the chosen architecture and runs as a non-root user where practical.
5. A root `compose.yaml` with services, ports, health checks, dependencies, environment wiring, and named volumes for MongoDB and required persistent uploads/queues.
6. `.dockerignore` files (root and/or per app as appropriate), plus safe example environment documentation. Do not commit actual secrets.

MongoDB may be run as a Compose service for local development, with a named data volume and health check. Preserve the ability to point production deployments at managed MongoDB. Do not assume Redis is required. Do not expose database ports publicly by default.

## Important implementation checks

- Inspect `backend/app.js` and route registration to determine health/readiness endpoints, CORS behavior, API prefix, and upload routes.
- Inspect all app env references (search `process.env`, `import.meta.env`, and `NEXT_PUBLIC_` / `VITE_`) before writing Compose configuration.
- Inspect `client/next.config.mjs`, image handling, static assets, and whether standalone output is configured.
- Inspect the admin API client/configuration and router fallback requirements.
- Inspect `img/index.js`, upload config/controllers, and any paths returned to callers. Confirm whether media files are served from the service or external storage.
- Check worker queue paths and mounts. Keep worker and API file paths consistent if inline and external worker modes are both supported.
- Set upload/request body limits consistently across the reverse proxy and app services.
- Ensure services bind to `0.0.0.0` inside containers.
- Add graceful shutdown and useful health checks without exposing secrets in logs.
- Avoid running `npm install` without lockfile consistency. Use `npm ci` with the matching `package-lock.json`, or use the package manager/lockfile actually selected for each app. The repository has both npm and pnpm lockfiles in some directories; choose one consistently and document it.
- Keep generated `node_modules`, `.next`, `dist`, logs, `.env*`, and uploaded media out of image build contexts unless explicitly needed.

## Acceptance checklist

- `docker compose config` succeeds with documented example environment values.
- Images build from a clean checkout using committed lockfiles.
- MongoDB data persists across container recreation.
- Backend waits for MongoDB readiness (or retries safely) and becomes healthy.
- Public client, admin, API, and media service are reachable on documented local URLs.
- Client server-side API calls work using Compose DNS; browser requests use valid browser-visible URLs.
- CORS permits the configured local frontend/admin origins.
- A representative media upload works and survives recreation when persistence is intended.
- Optional video worker can access the same queue/storage paths as the API.
- No secrets are included in image layers, compose defaults, or committed files.
- Production containers use production commands, handle termination, and avoid unnecessary root privileges.
- Document startup, shutdown, logs, rebuild, environment setup, volume backup/restore, and service URLs.

## Suggested handoff prompt

“Read `DOCKER_HANDOFF.md` and inspect the existing source/configuration in all four apps. Implement and document a complete Docker Compose setup for local development and production-ready container builds. Preserve existing app behavior, use the committed lockfiles, handle MongoDB and media/video persistence correctly, distinguish container-only URLs from browser-visible frontend URLs, keep secrets out of images, and verify builds/configuration. Report every file changed, the exact commands and outcomes, and any assumptions or remaining deployment-specific settings.”
