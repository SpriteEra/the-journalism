# The Journalism — Complete Docker Handoff Context

This repository is a monorepo for a Hindi news platform. It contains a public Next.js site, a Vite admin dashboard, a Fastify API, and a standalone media server.

## Repository structure

```text
backend/  Fastify 5 API, MongoDB, cron jobs, video worker, sockets, SEO, migrations
admin/    Vite 6 + React 19 admin dashboard
client/   Next.js 16 + React 19 public news website
img/      Express 5 media server, Sharp image conversion, FFmpeg video compression
```

## Services and ports

| Service | Technology | Internal port | Development URL | Entry point |
|---|---|---:|---|---|
| MongoDB | MongoDB | 27017 | host service | separate container |
| API | Node 20+, Fastify 5 | 5000 | http://localhost:5000 | backend/index.js |
| Public client | Next.js 16 | package script is 3010 | env/README often use 3000 | client/ |
| Admin | Vite 6 + React 19 | 5173 | http://localhost:5173 | admin/index.html |
| Media server | Express 5 + Sharp + FFmpeg | 8000 | http://localhost:8000 | img/index.js |
| Video worker | Node | none | none | backend/worker.js |
| Redis | Optional | 6379 | none | optional cache |

Port mismatch: Next package scripts use port 3010, while `.env`, CORS, and documentation use browser port 3000. Recommended mapping is `3000:3010` internally.

## Architecture

```text
Browser
  ├─ Next public client ──> Fastify API
  ├─ Vite admin panel ────> Fastify API + Socket.IO
  └─ media/CDN/R2

Fastify API
  ├─ MongoDB (required)
  ├─ Mongo backup connection (optional)
  ├─ Redis (optional, partially implemented)
  ├─ R2 or media server for images/videos
  ├─ Firebase push (optional)
  ├─ SMTP email (optional)
  ├─ YouTube RSS/API/WebSub (optional)
  └─ SpriteEra external service (optional)

Video worker
  ├─ MongoDB VideoJob collection
  ├─ shared queue directory
  ├─ FFmpeg
  └─ R2 or media server
```

The API runs scheduling jobs in-process: news publishing, live promotion, YouTube sync, featured expiry, and log cleanup. A separate worker is optional and recommended for video processing.

## Runtime requirements

- Backend requires Node 20 or newer; pnpm 10.8.1 is declared. A package-lock is also present.
- Admin is a static Vite build; output is `admin/dist/`.
- Public client is Next.js 16.4.6 and React 19.3.1. Prefer Node 22 for a Docker build.
- Media server needs FFmpeg and Sharp. Use Debian or another image with FFmpeg support.
- MongoDB is required. Inside containers, `MONGO_URL` must use the Compose service name, for example `mongodb://mongo:27017/thejournalism`, never `127.0.0.1`.
- Docker contexts must exclude `node_modules`, `.next`, `dist`, logs, uploads, queues, and ZIP files.

## Backend API

- Entry: `backend/index.js`
- App builder: `backend/app.js`
- API prefix: `/api/v1`
- Health: `GET /api/v1/health`
- SEO: `/robots.txt`, `/sitemap.xml`, `/sitemap-news.xml`, `/sitemap-taxonomy.xml`, `/sitemap-articles-<page>.xml`
- YouTube webhook: `/webhook/youtube`
- Default listen: host `0.0.0.0`, port `5000`
- MongoDB failure is logged but the Fastify server continues; health returns 503 until MongoDB is ready.
- Socket.IO is enabled and must be included in reverse-proxy WebSocket routing.
- Default persistent local directories: `backend/logs`, `backend/uploads`, `backend/video-queue`.
- Multipart temp files use OS temp storage and must have enough disk capacity.

## Public Next.js client

- App Router project in `client/`.
- Development: `next dev -p 3010`; production: `next start -p 3010`.
- Server-to-server API variable: `SERVER_API_URL`, default `http://localhost:5000/api/v1`.
- Public variables use `NEXT_PUBLIC_*`:
  - `NEXT_PUBLIC_SITE_URL`
  - `NEXT_PUBLIC_SITE_NAME`
  - `NEXT_PUBLIC_SITE_DESCRIPTION`
  - `NEXT_PUBLIC_IMAGE_CDN_HOSTS`
  - `NEXT_PUBLIC_GOOGLE_SOURCE_URL`
  - `NEXT_PUBLIC_SOCIAL_FACEBOOK`
  - `NEXT_PUBLIC_SOCIAL_X`
  - `NEXT_PUBLIC_TWITTER_HANDLE`
  - `NEXT_PUBLIC_SOCIAL_INSTAGRAM`
  - `NEXT_PUBLIC_SOCIAL_YOUTUBE`
  - `REVALIDATE_HOME`
  - `REVALIDATE_ARTICLE`
  - `REVALIDATE_LIST`
  - `REVALIDATE_MENU`
- `next.config.mjs` rewrites SEO routes to the API. It derives the API origin from `SERVER_API_URL` by removing `/api/v1`.
- Browser-facing variables must contain public domains. Container DNS names are suitable only for server-side container-to-container calls.
- `NEXT_PUBLIC_*` values need to be available during `next build`; rebuild the image after public URL/domain changes.

## Admin Vite application

- Static build output: `admin/dist/`.
- Build: `pnpm build`; test plus build: `pnpm verify`.
- Vite variables are embedded at build time:
  - `VITE_BACKEND_URL`
  - `VITE_SOCKET_URL`
  - `VITE_IMAGE_SERVER_DOMAIN`
  - `VITE_CLIENT_URL`
  - `VITE_SITE_URL`
  - `VITE_FIREBASE_FCM_VAPID_KEY`
  - `VITE_SERVER_DOMAIN` is referenced by source but missing from checked-in env examples
- `VITE_BACKEND_URL` commonly ends in `/api/v1/admin/`.
- Build a static admin image, or serve `dist/` through Nginx.
- Rebuild after changing `VITE_*` values.

Known inconsistency: source files use `VITE_SERVER_DOMAIN`, but it is absent from current env files. Docker setup should add it or correct the source to use `VITE_BACKEND_URL` consistently.

## Media server

- Entry: `img/index.js`; public port 8000.
- Provides image upload, image transformation/serving, image deletion, video upload, and `/api/v1/upload-stream`.
- Persistent directory: `img/uploads/`.
- Subdirectories: original-videos, videos, temp, delete-queue.
- Mount `img/uploads/` to a named volume or bind mount.
- Variables:
  - `IMG_URL` — public/container media base URL
  - `SERVER_URL` — API origin allowed by media CORS
  - `ADMIN_URL` — admin origin allowed by media CORS
- The backend uses internal `IMG_URL=http://media:8000` when calling it by Docker DNS; browser-facing values should use the public media domain.
- This server stores files locally and is not horizontally safe unless volumes and file access are shared or storage is moved to R2.

## Storage modes

`STORAGE_DRIVER=img` uses the standalone media server.
`STORAGE_DRIVER=r2` uses Cloudflare R2.
With no setting, production defaults to R2 and non-production defaults to `img`.

R2 variables:

- `R2_ENDPOINT`
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`
- `R2_PUBLIC_URL`
- `MAX_IMAGE_WIDTH` (default 1600)

Media-server variables:

- `IMG_URL`
- `SERVER_URL`
- `ADMIN_URL`

R2 is recommended for production to avoid persistent local media volumes and horizontal-scaling problems.

## Required backend variables

- `MONGO_URL`
- `ACCESS_TOKEN_SECRET`
- `REFRESH_TOKEN_SECRET`
- `FRONTEND_URL`
- `ADMIN_URL`
- `NODE_ENV`

Core defaults:

- `PORT=5000`
- `HOST=0.0.0.0`
- `ACCESS_TOKEN_EXPIRES=1d`
- `REFRESH_TOKEN_EXPIRES=30d`
- `ACCESS_COOKIE_EXPIRES=<minutes>`
- `REFRESH_COOKIE_EXPIRES=<days>`
- `ALLOW_PUBLIC_SIGNUP=false`
- `TRUST_PROXY=false` locally; normally true behind a trusted proxy
- `RATE_LIMIT_MAX=300`

## Backend URL variables

- `FRONTEND_URL`
- `FRONTEND_URL_PROD`
- `FRONTEND_URL_PROD2`
- `ADMIN_URL`
- `IMG_URL`
- `SITE_URL`
- `YT_WEBHOOK_URL`

CORS browser origins must be public/origin-facing URLs, for example `http://localhost:3000`, `http://localhost:5173`, or HTTPS production domains. Container service names are not browser origins.

## SEO variables

- `SITE_NAME`
- `SITE_URL`
- `SITE_LANG=hi`
- `SITE_LOCALE=hi_IN`
- `SITE_LOGO`
- `SEO_DEFAULT_IMAGE`
- `TWITTER_SITE`
- `SITEMAP_LIMIT=1000`
- `SITEMAP_CACHE_SECONDS=300`
- `ROBOTS_DISALLOW=/dashboard,/admin,/api`
- `SEO_PATHS` — JSON object with news/category/live route patterns

## Optional integrations

Mongo backup:

- `MONGO_DB_BACKUP`
- `backup.controller.js` makes a separate Mongo connection. It should be a valid URI or the feature should be made lazy before Docker startup.

Redis/cache:

- `REDIS_URL`
- `CACHE_PREFIX=news:`
- `CACHE_MAX_ENTRIES=2000`

Redis is optional. The built-in cache is in-memory. `ioredis` is not currently in `backend/package.json`; add it before enabling Redis.

Uploads/videos:

- `MAX_IMAGE_MB=256`
- `MAX_VIDEO_MB=300`
- `MAX_IMAGE_WIDTH=1600`
- `VIDEO_STORAGE_PROVIDER=media-server`
- `VIDEO_QUEUE_DIR=video-queue`
- `VIDEO_WORKER_INLINE=false`
- `FFMPEG_THREADS=1`
- `FFMPEG_NICE=10`
- `OLD_IMG_URLS` — comma-separated old media hosts
- `IMG_UPLOADS_DIR` — migration scripts only

YouTube:

- `YT_AUTO_SYNC=false`
- `YT_CHANNEL_IDS` — comma-separated channel IDs
- `YOUTUBE_API_KEY` — optional API key for full backfill/durations/tags
- `YT_SYNC_CRON=*/15 * * * *`
- `YT_DEFAULT_LOCATION=india`
- `YT_WEBSUB_SECRET`
- `YT_WEBHOOK_URL`

Firebase:

- `FIREBASE_SERVICE_ACCOUNT` — full JSON
- `FIREBASE_SERVICE_ACCOUNT_B64` — base64 JSON
- `FIREBASE_PROJECT_ID`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL`
- or `backend/serviceAccountKey.json`

If no credential method is configured, push notifications are disabled.

Email:

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_SERVICE`
- `SMTP_MAIL`
- `SMTP_PASS`

Logging:

- `LOG_DIR=logs`
- `LOG_KEEP_DAYS=15`
- `LOG_RETENTION_DAYS=10`
- `LOG_LEVEL=info|debug|warn|error|fatal`

SpriteEra/OraAI:

- `SPRITEERA_SERVER_API_URL`
- `SPRITEERA_SERVER_PUBLIC_KEY`
- `SPRITEERA_SERVER_SECRET_KEY`

Admin seed and notifications:

- `ADMIN_EMAIL`
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD`
- `ADMIN_FULLNAME`

## Persistent volumes

Use named volumes or host bind mounts for:

```text
mongo-data         MongoDB
mongo-backup-data  Optional backup MongoDB
api-logs           backend/logs
api-uploads        backend/uploads
api-video-queue    backend/video-queue
media-uploads      img/uploads
redis-data         Optional Redis
```

When `worker.js` is separate, mount the exact same `VIDEO_QUEUE_DIR` in API and worker containers. MongoDB data is the primary application data. Back up MongoDB and R2/media outside the container host.

## Recommended Compose services

1. `mongo`
2. `api`
3. `public-client`
4. `admin`
5. `media` if using local media storage
6. `video-worker` for the optional worker
7. `redis` if cache is enabled
8. `nginx`, Traefik, or Caddy in production

Suggested internal topology:

```text
mongo:27017
api:5000
public-client:3010
admin:5173 in development or static port 80 in Nginx
media:8000
redis:6379
```

Production routing:

```text
public news and SEO -> public Next.js
/api/v1/*           -> Fastify API
/webhook/*          -> Fastify API
/socket.io/*        -> Fastify API with WebSocket upgrade
admin app           -> Nginx static build
media/CDN           -> media server or R2
```

## Dockerfile baseline

- `backend/Dockerfile`: Node 20/22, pnpm, copy backend, expose 5000, run `node index.js`.
- `backend/Dockerfile.worker`: same image or target, run `node worker.js`.
- `admin/Dockerfile`: multi-stage Vite build and Nginx static server.
- `client/Dockerfile`: multi-stage Next build. Use `next start -p 3010`, preferably with standalone output if supported.
- `img/Dockerfile`: Node image with FFmpeg and Sharp, expose 8000, run `node index.js`.

Add a `.dockerignore` to every build context. Do not copy `.env` secret files or host `node_modules`/build output.

## Reverse proxy requirements

- Proxy WebSocket upgrades for `/socket.io/`.
- Allow large request bodies: 300 MB video or more.
- Set sufficient proxy read timeout for uploads.
- Preserve `Host`, `X-Forwarded-Proto`, and `X-Forwarded-For`.
- Set `TRUST_PROXY=true` only behind a trusted proxy.
- Route sitemap and robots requests to Next rewrites or directly to the API.
- Route `/sitemap-articles-*.xml` and `/sitemap*.xml` consistently.

## Startup order

1. Start MongoDB and wait for readiness.
2. Start API.
3. Start public client and admin.
4. Start media server if using `STORAGE_DRIVER=img`.
5. Start Redis if enabled.
6. Start video worker if enabled.
7. Verify `/api/v1/health`.
8. Run migrations or seed scripts only during explicit deployment steps.

Seed an existing database by running in `backend/`:

```text
ADMIN_EMAIL=<email> ADMIN_USERNAME=<name> ADMIN_PASSWORD=<secret> node scripts/seed-admin.js
```

Existing migration scripts include news-status, taxonomy, permissions, scheduled-news, short-video, and R2 migration. Do not run one-time migrations automatically at every container start unless they are explicitly idempotent and needed.

## Tests

Backend:

```text
cd backend
pnpm test
```

Admin:

```text
cd admin
pnpm test
pnpm build
# or pnpm verify
```

Admin route-contract tests use `admin/src/test/backend-routes.json` and should match exported backend routes.

Public client:

```text
cd client
pnpm build
pnpm lint
```

Validation after Dockerization:

- API health with Mongo online and offline
- public homepage, article, list, sitemap, robots
- admin login, CRUD operations, and permissions
- Socket.IO connection
- image upload/serving/deletion
- short-video and news-video upload
- video worker processing
- CORS and cookies behind HTTPS
- YouTube webhook and cron if enabled

## Important implementation caveats

- Existing env files may contain deployment values or example secrets. Use Docker secrets and never copy real credentials into image layers.
- Admin `.env.production` contains production URLs and a public Firebase VAPID key.
- Next package scripts use 3010 but environment/CORS examples use 3000.
- `VITE_SERVER_DOMAIN` is missing from env examples even though source references it.
- Redis support is partial; `ioredis` is not installed in package dependencies.
- API cron/scheduling runs inside each API process. Multiple replicas require single-scheduler discipline or a database-safe distributed scheduler design.
- The standalone media server uses local disk and cron deletion tasks, so it must use a persistent shared volume or R2.
- Vite variables require rebuild for domain changes.
- `NEXT_PUBLIC_*` and Next rewrite variables need build/runtime consideration; rebuild after public-domain changes.
- The repository includes generated `.next`, `dist`, `node_modules`, uploads, logs, zip files, and queues; add ignore rules.

## Production recommendation

- Use HTTPS domains for public site, admin, API, and media/CDN.
- Use R2/CDN as the primary media storage.
- Put Nginx/Traefik/Caddy in front of API and Next services.
- Add WebSocket support and large upload limits.
- Use MongoDB with off-host backups.
- Run video processing in a separate worker container.
- Store JWT secrets, Mongo credentials, SMTP passwords, Firebase credentials, R2 credentials, and YouTube keys in Docker/host secrets or a secret manager.
- Back up MongoDB and R2/media separately.
- Do not run migrations or `docker compose up` against existing production data until backup and migration plans are complete.
