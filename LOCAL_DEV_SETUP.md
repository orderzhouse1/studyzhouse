# StudyzHouse — Local development on this PC

## Running now

- Web: http://localhost:3000
- API: http://localhost:4000
- Dev DB: Docker Postgres on `127.0.0.1:5434` (`studyhouse_dev`) — isolated from production Neon
- Test DB: Docker Postgres on `127.0.0.1:5433` (`studyhouse_test`)
- Compose: `docker compose -f docker-compose.dev.yml up -d --wait`

## Seed accounts (local only)

- super@example.com / SuperAdmin123!
- admin@example.com / Admin123456!
- student@example.com / Student123!
- student2@example.com / Student123!

## Safety

- Production secrets: `%USERPROFILE%\.studyzhouse-tools\secrets\production\`
- Snapshot: `%USERPROFILE%\.studyzhouse-tools\snapshots\`
- Git safety bundles: `%USERPROFILE%\.studyzhouse-tools\git-safety\`
- Gemini local default: disabled
- Referral program default: disabled (`enabled: false`)
- Do not use production Neon as DATABASE_URL

## Neon (optional later)

Form still available when needed: `node scripts/dev-db-setup-server.mjs` → http://127.0.0.1:8787/

## Migrations note

Production has **all 16** migrations applied. Local empty DBs use `prisma db push` then `migrate resolve --applied` because there is no baseline/init migration (history starts at additive 20260519…).

## Commands

```bash
docker compose -f docker-compose.dev.yml up -d --wait
pnpm install
pnpm db:generate
pnpm db:seed
pnpm typecheck
pnpm --filter @studyhouse/api test
pnpm dev
```
