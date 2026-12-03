#!/bin/sh
# Build for Vercel. Vercel runs only the build (no start script), so the database work happens here:
# generate the Prisma client, apply migrations, optionally load the demo data once, then build.
set -e
if [ -z "$DATABASE_URL" ]; then
  echo "ERROR: DATABASE_URL is not set. Add a Postgres database (e.g. Vercel Storage → Neon) and redeploy." >&2
  exit 1
fi
npx prisma generate
npx prisma migrate deploy
if [ "$SEED_DEMO" = "1" ]; then
  SEED_IF_MISSING=1 npx tsx prisma/seed.ts
fi
npx next build
