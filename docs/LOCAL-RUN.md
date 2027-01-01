# Local run action plan

- Purpose: run this app end-to-end on the local Supabase stack, replacing the hosted project entirely.
- Starting state: OrbStack installed but daemon off, Supabase CLI absent, no `.env.local`, checkout on `devin/fix-make-check-lint`.
- Verification gate for any code change remains `make check` (see AGENTS.md).

## 1. Start the container runtime

- Launch OrbStack.

```bash
open -a OrbStack
```

- Verify the Docker daemon answers.

```bash
docker info >/dev/null && echo ok
```

## 2. Install the Supabase CLI

```bash
brew install supabase/tap/supabase
```

- Verify the install.

```bash
supabase --version
```

## 3. Start the local stack

- Run from the repo root; the first run pulls roughly 3 GB of images.

```bash
supabase start
```

- Capture the printed endpoints and keys.

```bash
supabase status
```

- The status output yields the API URL (`http://localhost:54321`), `anon key`, `service_role key`, Postgres URL (`postgresql://postgres:postgres@localhost:54322/postgres`), Studio (`http://localhost:54323`), and Inbucket (`http://localhost:54324`).

## 4. Configure environment variables

- Create `.env.local` in the repo root; the file is already gitignored.

```bash
cat > .env.local <<'EOF'
NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key from supabase status>
DATABASE_URL=postgresql://postgres:postgres@localhost:54322/postgres
DIRECT_URL=postgresql://postgres:postgres@localhost:54322/postgres
EOF
```

## 5. Provision the database schema

- `supabase start` already applied `supabase/migrations/`, which creates the app tables with `IF NOT EXISTS`.
- Mark the overlapping Prisma init migration as applied so `migrate deploy` does not re-create existing tables.

```bash
pnpm exec prisma migrate resolve --applied 20250314184546_init
```

- Deploy the remaining Prisma migrations (RLS policies and later changes).

```bash
pnpm exec prisma migrate deploy
```

- Regenerate the Prisma client so types match the live schema.

```bash
pnpm exec prisma generate
```

- Verify in Studio at `http://localhost:54323` that the `Product` and `Order` tables exist and have RLS policies.

## 6. Launch the app

```bash
pnpm dev
```

- Open `http://localhost:3000`.

## 7. Smoke test the flows

- Sign up at `/signup`; accounts are auto-confirmed because `enable_confirmations = false` in `supabase/config.toml`.
- Sign in at `/login`; the provider redirects authenticated users to `/dashboard`.
- Add a product in the dashboard, then buy it from `/products` while signed in.
- Confirm the purchase appears at `/orders` and the row lands in the `Order` table in Studio.
- Outbound emails, if any, appear in Inbucket at `http://localhost:54324`.

## 8. Stop, restart, reset

- Stop the stack while preserving data.

```bash
supabase stop
```

- Rebuild the database from migrations on the next run.

```bash
supabase db reset
```

- Destroy all local volumes for a clean slate.

```bash
supabase stop --no-backup
```

## Failure modes

- `supabase start` failing on ports means another project is running; list with `docker ps --filter name=supabase` and stop it by project id.
- A `P3009`/table-exists error from `migrate deploy` means step 5's `migrate resolve` was skipped.
- Login redirect loops usually mean `.env.local` was created after `pnpm dev` started; restart the dev server.
