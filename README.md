# MUVIO Backend

NestJS REST API, PostgreSQL/Prisma, Redis/BullMQ, FFmpeg HLS worker, and dual Local/S3 storage adapters.

## Requirements
- Docker Engine + Docker Compose
- Node.js 22+ and npm (for local development)
- FFmpeg + FFprobe (included in the production Docker image)
- Optional AWS S3 bucket and IAM credentials when `STORAGE_MODE=S3` or `BOTH`

## Quick start
1. Copy `.env.example` to `.env` and set strong random values for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `LOCAL_SIGNING_SECRET`.
2. Set `STORAGE_MODE=BOTH` for dual storage. For local-only development, use `LOCAL`; `BOTH` requires valid AWS credentials and a bucket because replication is strict.
3. Start services: `docker compose up --build -d`.
4. The API container applies migrations and runs the idempotent admin seed at startup. Set `ADMIN_EMAIL` and `ADMIN_INITIAL_PASSWORD` in `.env` before first boot. The seed requires an initial password of at least 14 characters.
5. Register a user at `POST /api/v1/auth/register`. Promote the first administrator using a controlled SQL operation or seed configuration; do not expose public admin self-registration.
6. API docs: `http://localhost:4000/docs`.

## Local development
```bash
npm install
cp .env.example .env
# Start PostgreSQL and Redis separately, then:
npx prisma generate
npx prisma migrate dev --name init
npm run start:dev
# In another terminal:
npm run worker
```

## API endpoints
- `POST /api/v1/auth/register` — create user and initial profile
- `POST /api/v1/auth/login` — obtain access and refresh tokens
- `POST /api/v1/auth/refresh` — rotate refresh token (old token is revoked)
- `POST /api/v1/auth/logout` — revoke refresh token
- `POST /api/v1/uploads/sessions` — create upload session (Bearer token; ADMIN/SUPER_ADMIN only)
- `PUT /api/v1/uploads/sessions/:id/chunks/:index` — multipart field `chunk`
- `POST /api/v1/uploads/sessions/:id/complete` — assemble and enqueue transcoding
- `GET /api/v1/uploads/sessions/:id` — upload status
- `GET /api/v1/stream/assets/:id/urls` — issue signed manifest URLs

## Upload protocol
Create a session with filename, byte size and exactly one `titleId` or `episodeId`. Upload zero-based chunks using multipart form-data field `chunk`, each exactly `UPLOAD_CHUNK_SIZE_BYTES` except the final chunk. The current implementation uses server-side local staging, so the upload temp volume must be persistent during upload assembly. Use a reverse proxy with request body limits/timeouts aligned to the configured chunk size.

## Storage behaviour
- `LOCAL`: writes output to `LOCAL_STORAGE_ROOT`.
- `S3`: writes output to the configured bucket.
- `BOTH`: writes each object to both providers and reports failure if either replica fails. Failed replication should be retried by operational recovery; do not publish partially replicated content.

S3 credentials should be provided through workload IAM roles in production. Do not commit `.env`, keys, or media. CloudFront private-key signing is intentionally kept outside the first worker iteration; the current S3 adapter returns short-lived S3 presigned URLs. CloudFront integration can be added without changing the storage interface.

## Security notes before public production
This is a Phase 2 foundation, not a security-audited public streaming service. Before internet exposure, add email verification/password reset, account lockout and rate limiting at the gateway, admin bootstrap via a one-time secret, profile ownership checks, upload ownership/authorization checks, malware/content validation, virus scanning, media type probing, distributed upload idempotency, HLS child-segment signing (or signed cookies), range streaming, audit logging, backups, monitoring, and a formal copyright/takedown process. Use TLS, private database/Redis networks, least-privilege IAM, and secret management.

## Important implementation limitations
- `BOTH` is strict replication, not asynchronous replication. S3 must be configured or jobs will fail by design. Upload endpoints are administrator-only; seed an initial administrator before uploading.
- The initial HLS worker emits separate H.264/AAC VOD playlists per quality and a master playlist. It does not yet remux alternate audio tracks or convert uploaded SRT/VTT tracks; that is a follow-up worker enhancement.
- The local HLS delivery route rewrites nested playlists and segment references to short-lived signed URLs. The first playback endpoint intentionally returns the LOCAL signed manifest URL only; S3 replication is enabled for durability, but private S3/CloudFront playback and failover are not exposed yet. Do not publish private HLS output through a public bucket.
- The upload controller currently uses in-memory Multer chunk buffering, so keep chunk size bounded (default 8 MiB) and tune worker/API memory limits.

## Environment variables
See `.env.example`. Required secrets must be unique and randomly generated. `STORAGE_MODE=BOTH` requires `AWS_REGION`, `AWS_S3_BUCKET`, and working AWS credentials or an attached IAM role.
