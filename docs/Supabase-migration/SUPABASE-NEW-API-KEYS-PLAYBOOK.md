# Playbook: move any Next.js + Supabase project to the new API keys (and, optionally, dev to local)

A project-agnostic guide. It assumes a project built to the same standards as DeviceDock / IMS / Hisab:

- Next.js App Router, with `@supabase/ssr` for browser, server and middleware clients;
- a `supabaseAdmin` client for server-only work;
- `tsx` scripts in `supabase/scripts` that load `.env.local` and then `.env`;
- deployed on Vercel.

Copy this file into a project, then write a short project-specific doc next to it. The DeviceDock one,
`SUPABASE-NEW-API-KEYS-DEVICEDOCK.md`, is an example: inventory table, status checklist.

Last checked against Supabase docs: 2026-12-11.

---

## Part A: Why, and when

Supabase is replacing the two legacy JWT-based keys:

| Legacy                     | New                                  | Rules                                                                                 |
| -------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------- |
| `anon` (`eyJhbG…`)         | **publishable** (`sb_publishable_…`) | Safe in the browser; RLS applies, the same as anon                                    |
| `service_role` (`eyJhbG…`) | **secret** (`sb_secret_…`)           | Server only; bypasses RLS; **a browser request using it gets 401** (User-Agent check) |

Timeline:

| Date               | Event                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2024-09-12         | Announced (GitHub `supabase` discussion #29260)                                                                                                                          |
| 2025-06-17         | New keys available on all projects                                                                                                                                       |
| Nov 2025 (planned) | New and restored projects created without legacy keys; monthly reminder emails                                                                                           |
| **Early 2027**     | Legacy keys removed. The current docs say "early 2027"; the original plan said "late 2026, TBC". **No exact date published.** Check the docs page below before starting. |

Facts the plan relies on:

- Creating new keys **does not** affect the legacy keys. Both work side by side until you disable the legacy ones.
- Disabling legacy keys is **reversible**: you can re-enable them.
- The new keys are **not JWTs**. They go in the `apikey` header; supabase-js does this for you. They can't be decoded,
  and they don't prove who a user is.
- User sessions and access tokens are unaffected. They are signed by the project's JWT secret, or by signing keys.
  Moving to asymmetric **JWT signing keys** is a **separate, optional** migration (Part C, step 9).
- Recommended env names: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`. Never prefix the secret
  with `NEXT_PUBLIC_`.

Sources:

- https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys
- https://supabase.com/docs/guides/api/api-keys
- https://github.com/orgs/supabase/discussions/29260

---

## Part B (optional): move the dev project to a local Supabase stack

Do this first if you want to drop the cloud dev project. Skip it if dev stays in the cloud.

Prerequisites:

- **Docker Desktop** running.
- The Supabase CLI through `npx supabase`; check the version with `npx supabase --version`.
- `pg_dump` and `psql` on PATH, at the same major version as the project's Postgres or newer.

**B1. Inspect the dev project.** This is read-only. In its SQL editor, note:

- Postgres version: `select version();`
- table count;
- `auth.users` count;
- storage buckets and files: `select bucket_id, count(*) from storage.objects group by 1;`
- cron jobs: `select jobname, schedule from cron.job;`
- Vault secrets and Edge Functions, from the dashboard.

**B2. Back up into a folder outside the repo**, for example `D:\Projects\supabase-local\<project>-dev\backup`. Set
the connection string yourself; don't paste it into chat:

```powershell
$env:DEV_DB_URL = "<dev connection string from dashboard → Connect>"
```

```powershell
npx supabase db dump --db-url $env:DEV_DB_URL -f roles.sql --role-only
```

```powershell
npx supabase db dump --db-url $env:DEV_DB_URL -f schema.sql
```

```powershell
npx supabase db dump --db-url $env:DEV_DB_URL -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes" -x "storage.vectors_objects"
```

```powershell
pg_dump $env:DEV_DB_URL -Fc -f full.dump
```

Then:

- download every Storage file by hand; a dump doesn't contain files;
- screenshot **Auth → URL Configuration / Emails / Providers**;
- copy the `backup` folder off the PC.

**B3. Create the stack.** In the parent folder (not the repo), run `npx supabase init`. In the generated config:

- set the Postgres major version to match B1;
- pick a **unique port block** per project, so stacks can run side by side. Used so far: 543xx Hisab, 553xx IMS,
  563xx DeviceDock;
- set `auth.site_url` / `additional_redirect_urls` to `http://localhost:<port>`.

Then run `npx supabase start`.

**B4. Restore:**

```powershell
psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql --command "SET session_replication_role = replica" --file data.sql --dbname "postgresql://postgres:postgres@127.0.0.1:<db-port>/postgres"
```

**B5. Verify:**

1. Run the row-count query below in cloud and in local Studio. The results must match.
2. Re-create cron jobs from their migrations, because dumps don't carry them.
3. Re-upload the Storage files to the same paths.

```sql
select table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int as row_count
from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE'
union all select 'auth.users', count(*)::int from auth.users
order by 1;
```

**B6. Point the app at the local stack.** Put the values from `npx supabase status` into `.env.local`, which takes
priority over `.env` in both Next.js and the scripts:

- the URL;
- the publishable and secret keys (older CLIs print `anon` / `service_role`, and both work with the fallback in Part C);
- `DATABASE_URL`.

Auth emails land in the local Mailpit.

**B7. Use the local stack for at least a day, then delete the cloud dev project.** Before deleting, check that:

- the counts matched;
- the backup is off the PC;
- Vercel Preview / Development don't point at the dev project.

**Never run `npx supabase stop --no-backup` or `npx supabase db reset`** on the local stack unless you mean to wipe it.

---

## Part C: Migrate to the new keys

### Step 1: Inventory

From the repo root:

```powershell
rg -n "SUPABASE_ANON_KEY|SERVICE_ROLE_KEY|anon_key|service_role" --glob "!node_modules" --glob "!*.lock"
```

Sort every hit into one of these:

- **browser/server client**: becomes publishable;
- **admin client / API route / script**: becomes secret;
- **SQL**: `GRANT … TO service_role` is a Postgres **role**. Leave it alone. Only a literal key inside SQL needs changing;
- **docs**.

Also check things that live outside the code:

- Edge Functions and `supabase/config.toml` (`verify_jwt`);
- `pg_net` / Database Webhooks / cron jobs that send a key;
- Vault secrets;
- CI secrets (GitHub Actions);
- third-party integrations (Zapier, n8n, Retool);
- mobile apps already in users' hands.

### Step 2: Code change, with fallback (one PR)

Add one place that reads the keys:

```ts
// src/lib/supabase/env.ts
// The new Supabase keys replace anon/service_role; the legacy names stay as a fallback
// until every environment has the new variables. NEXT_PUBLIC_* must be referenced
// literally so Next.js can inline them into the browser bundle.
export function getSupabaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL");
  return url;
}

export function getSupabasePublishableKey(): string {
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or legacy NEXT_PUBLIC_SUPABASE_ANON_KEY)",
    );
  }
  return key;
}
```

```ts
// src/lib/supabase/env.server.ts  (import "server-only" if the package is installed)
export function getSupabaseSecretKey(): string {
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing SUPABASE_SECRET_KEY (or legacy SUPABASE_SERVICE_ROLE_KEY)");
  return key;
}
```

Then:

- replace every direct `process.env.…ANON_KEY` / `…SERVICE_ROLE_KEY` read with these getters. That covers the browser
  client, server client, middleware, auth callback route, admin client, and any API route that checks env vars;
- in `tsx` scripts, use the same `??` fallback, through a relative import or inline;
- keep `@supabase/supabase-js` at a recent `2.x` and `@supabase/ssr` at the current `0.x`;
- update README / project guide to show the new names;
- run lint and `tsc --noEmit`, then test twice: with **only the legacy variables**, then with **only the new ones**.

Deploy it. Nothing changes for users yet.

### Step 3: Create keys in each Supabase project (dev first, then prod)

Dashboard → **Settings → API Keys → "Publishable and secret API keys"** → **Create new API keys**. Then:

- copy the **publishable** key;
- create **one secret key per consumer**, for example `vercel-web` and `local-scripts`, plus `ci` if needed. A leak
  then means revoking only one key.

Secret keys are hidden until revealed, and every reveal is audit-logged.

### Step 4: Local env files

Add `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (the `local-scripts` key) to the matching `.env*`
file. **Keep the old lines.** Run the app and the scripts.

### Step 5: Vercel

Add both names for Production, marking the secret **Sensitive** and using the `vercel-web` key. Add them to Preview /
Development too if those use Supabase. Leave the old variables in place, then **Redeploy**, because `NEXT_PUBLIC_`
values are baked in at build time.

To roll back: **Deployments → previous production deployment → ⋯ → Instant Rollback**.

### Step 6: Check production

Check each of these on the live site:

- sign up, sign in and sign out;
- the password reset email and its link;
- one action per admin/secret-key path;
- the main screens as a normal user;
- a Storage upload;
- anything Realtime, if used.

### Step 7: Other consumers

- **Edge Functions:** read `SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS`. These are JSON objects keyed by name,
  for example `JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!)["default"]`. Set `verify_jwt = false` and authorize
  inside the function, because an API key isn't a user identity.
- **pg_net / Database Webhooks:** send the secret key in an `apikey` header, not `Authorization: Bearer`. Store it in
  Vault.
- **CI secrets and integrations:** swap them now.

### Step 8: Disable legacy keys (after at least a day)

Dashboard → **Settings → API Keys** → legacy → **Disable** `anon` and `service_role`. Do dev first, wait a day, then
prod. If something breaks, re-enable them; this is reversible. Then find the missed consumer.

### Step 9 (optional, separate): JWT signing keys

Go to **Settings → JWT Keys** and move from the shared legacy JWT secret to asymmetric signing keys, dev first. Once
done, the server can use `supabase.auth.getClaims()` to verify users locally, which is faster than `getUser()` in
middleware.

### Step 10: Clean up (about a week later)

- Delete the legacy variables everywhere and redeploy.
- Remove the `??` fallbacks from the getters and scripts.
- If you did Part B, delete the `.env.local.cloud-dev-backup` copy.

---

## Part D: Checklist to copy into each project's doc

- [ ] Inventory done (code + Edge Functions + pg_net/webhooks + CI + integrations + mobile)
- [ ] (Optional) dev moved to local, verified, cloud dev deleted
- [ ] Code reads new names with legacy fallback, deployed
- [ ] Dev: keys created, `.env` updated, app + scripts checked
- [ ] Prod: keys created, Vercel updated, redeployed, checked
- [ ] Edge Functions / webhooks / CI / integrations switched
- [ ] Legacy keys disabled on dev, then prod
- [ ] (Optional) JWT signing keys migrated
- [ ] Clean-up: legacy vars and fallbacks removed

**Rules that apply throughout:**

- Never paste keys or connection strings into chat or commit them; `.env*` must be git-ignored.
- Change one environment at a time, dev before prod.
- Never point Preview at prod.
