# IMS dev database to local, then Hisab Prod: your steps

Written 2026-12-08. Goal: the Supabase organisation ends with **two** projects, **IMS Prod** (already there) and
**Hisab Prod** (new). The IMS **dev** project moves to a Supabase stack running on this PC, with all its data, and is
then deleted from the cloud.

> **Status 2026-12-08: Parts 1 and 2 are done** (run by Claude). The backups are in
> `D:\Projects\supabase-local\ims-dev\backup`, the local stack is running, all 49 table counts matched the cloud,
> and `.env.local` now points at the local stack (the old file is `.env.local.cloud-dev-backup`). Still yours:
> 1.4 (screenshots), copying the backup folder off this PC, signing in once locally, and Part 4. Part 3 (Vercel) is
> left as it is, by your choice.
> Part 5 (Hisab Prod) is handled separately.
>
> **Next:** deleting the dev project and putting Hisab online (GitHub, Vercel, `hisab.wirelessplus.net`, Resend)
> are in `DEV-DB-DELETE-AND-HISAB-DEPLOY.md`.
>
> **Local ports are 55321–55327, not the usual 5432x**, because a local Hisab stack (`supabase_db_hisab`) already uses 54322. The addresses below are the real ones.

**Order matters.** Nothing is deleted until the local copy has worked for at least a day (Part 4). Every step before
that is reversible.

What the IMS dev project holds today (read-only check, 2026-12-08):

| Item                                | Value                                                       | What it means for the move                                                    |
| ----------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Postgres                            | 17.6                                                        | The local stack must also run Postgres 17                                     |
| Size                                | 20 MB                                                       | The dump takes seconds                                                        |
| Auth users                          | 5                                                           | Copied with the data; the same logins and passwords work locally              |
| Public tables / migrations recorded | 46 / 189                                                    | `npm run migrate:dev` keeps working against local                             |
| Storage                             | 1 file: a company logo in the public `company-logos` bucket | The file itself is **not** in a database dump; download it by hand (step 1.3) |
| Cron jobs                           | `cleanup_old_notifications`, `close_stale_clock_sessions`   | Check they exist locally (step 2.4)                                           |
| Vault secrets, Edge Functions       | none                                                        | Nothing to move                                                               |

You need **Docker Desktop running** for every command in Parts 1 and 2 (the Supabase CLI runs Postgres in Docker).
The CLI is used through `npx`, so nothing extra to install. This applies to the IMS only. Hisab still uses no Docker.

---

## Part 1: Back up the dev project (nothing changes yet)

### 1.1 Make a folder outside the repo

```powershell
New-Item -ItemType Directory -Force D:\Projects\supabase-local\ims-dev\backup
```

Keeping it outside `WirelessPlusIMS` means the local Supabase stack never sees the repo's `supabase/migrations`
folder. If it did, it would try to run all 189 migrations on top of the restored data.

### 1.2 Dump the dev database twice

In a PowerShell window, set the dev connection string. Copy the `DATABASE_URL` value from `.env.local` yourself,
and don't paste it into chat:

```powershell
$env:DEV_DB_URL = "<the DATABASE_URL value from .env.local>"
```

```powershell
Set-Location D:\Projects\supabase-local\ims-dev\backup
```

The three files the restore uses (roles, schema, data):

```powershell
npx supabase db dump --db-url $env:DEV_DB_URL -f roles.sql --role-only
```

```powershell
npx supabase db dump --db-url $env:DEV_DB_URL -f schema.sql
```

```powershell
npx supabase db dump --db-url $env:DEV_DB_URL -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes" -x "storage.vectors_objects"
```

The three `-x` tables are Supabase system tables (empty here) that a restore isn't allowed to write. Supabase CLI
v3 writes the file relative to the folder that holds `supabase/`, so check where it landed.

A second, complete safety copy in Postgres's own format (uses the `pg_dump` 18 already installed):

```powershell
pg_dump $env:DEV_DB_URL -Fc -f ims-dev-full.dump
```

Check all four files exist and none is 0 bytes (`Get-ChildItem`). Also copy the `backup` folder somewhere off this
PC, such as OneDrive or a USB drive. **Once the cloud project is deleted, these files are the only copy.**

### 1.3 Save the one Storage file

Supabase dashboard → IMS **dev** project → **Storage** → `company-logos` → open the one folder → download
`logo-….png` into the `backup` folder. Note the folder name and file name; you re-upload it to the same path in
step 2.5.

### 1.4 Write down the dev project's dashboard-only settings

These live in the dashboard, not in the database, so a dump doesn't carry them. A screenshot of each is enough:
**Authentication → URL Configuration**, **Authentication → Emails** (SMTP settings, if custom), and
**Authentication → Sign In / Providers**. The email templates are already in the repo
(`supabase/email-templates`).

---

## Part 2: Run the IMS dev database locally

### 2.1 Create the local stack

```powershell
Set-Location D:\Projects\supabase-local\ims-dev
```

```powershell
npx supabase init
```

CLI v3 creates `supabase\config.jsonc` (not `config.toml`). It already had `"project_id": "ims-dev"` and
`"major_version": 17`. Two changes were made in it:

- every port moved from `543xx` to `553xx`, so this stack runs next to the local Hisab one;
- `auth.site_url` is `http://localhost:3000` and `additional_redirect_urls` allows `localhost:3000`,
  `127.0.0.1:3000` and `localhost:3001`, so password-reset and confirmation links work locally.

Start it (the first start downloads the images and takes a few minutes):

```powershell
npx supabase start
```

When it finishes, it prints the local URLs and keys. Run `npx supabase status` at any time to see them again. The
usual local addresses are:

| What                                                          | Address                                                   |
| ------------------------------------------------------------- | --------------------------------------------------------- |
| API (`NEXT_PUBLIC_SUPABASE_URL`)                              | `http://127.0.0.1:55321`                                  |
| Database (`DATABASE_URL`)                                     | `postgresql://postgres:postgres@127.0.0.1:55322/postgres` |
| Studio (local dashboard)                                      | `http://127.0.0.1:55323`                                  |
| Mailpit (every auth email lands here, nothing is really sent) | `http://127.0.0.1:55324`                                  |

### 2.2 Restore the dump into it

```powershell
Set-Location D:\Projects\supabase-local\ims-dev\backup
```

```powershell
psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql --command "SET session_replication_role = replica" --file data.sql --dbname "postgresql://postgres:postgres@127.0.0.1:55322/postgres"
```

`--single-transaction` means it either restores everything or nothing. If it stops with an error, send me the error
text (not the dump). `npx supabase db reset` gives you a clean, empty local database to try again.

### 2.3 Check the row counts match

Run this query twice: in the **cloud dev** SQL editor, then in **local Studio → SQL editor**
(`http://127.0.0.1:55323`). The two lists must be identical.

```sql
select table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int as row_count
from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE'
union all select 'auth.users', count(*)::int from auth.users
order by 1;
```

### 2.4 Check the two cron jobs

In local Studio's SQL editor:

```sql
select jobname, schedule from cron.job order by 1;
```

You should see `cleanup_old_notifications` and `close_stale_clock_sessions`. (The dump never carries cron jobs;
both were re-created on 2026-12-08 and match the cloud's schedule and command.) If either is missing, run the
`select cron.schedule(…)` block from `supabase/migrations/078_notification_retention_cleanup.sql` and
`092_auto_close_stale_clock_sessions.sql` in the local SQL editor.

### 2.5 Put the logo back

Local Studio → **Storage** → `company-logos` → create the same folder name → upload the logo with the same file
name. (The database row already points at that path; only the file itself is missing.)

### 2.6 Point the app at the local stack

First keep a copy of the current file. It is git-ignored by the `.env*` rule:

```powershell
Copy-Item D:\Projects\learning-projects\IMS\WirelessPlusIMS\.env.local D:\Projects\learning-projects\IMS\WirelessPlusIMS\.env.local.cloud-dev-backup
```

Then, in `.env.local`, change only these four lines to the values from `npx supabase status`:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<"anon key" from supabase status>
SUPABASE_SERVICE_ROLE_KEY=<"service_role key" from supabase status>
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres
```

`NEXT_PUBLIC_SITE_URL`, `RESEND_API_KEY` and `INVOICE_EMAIL_FROM` stay as they are.

### 2.7 Try it

If Hisab's dev server already uses port 3000, run the IMS on 3001: `npx next dev -p 3001`. Then sign in with a dev login and open inventory, orders and reports. Try a password reset: the email
appears in Mailpit (`http://127.0.0.1:55324`). Run `npm run migrate:show:dev`; it should say nothing is pending.

**Day to day:** Docker Desktop running, then `npx supabase start` in `D:\Projects\supabase-local\ims-dev`, then
`npm run dev` in the repo. `npx supabase stop` keeps the data. **Never run `npx supabase stop --no-backup` or
`npx supabase db reset`** unless you mean to wipe the local data.

---

## Part 3: Check Vercel before deleting anything

Vercel → IMS project → **Settings → Environment Variables**. Look at `NEXT_PUBLIC_SUPABASE_URL` in the **Preview**
and **Development** columns:

- If either points at the **dev** project's URL, preview deployments will break once dev is deleted (Vercel can't
  reach your PC). Since all work goes straight to `main`, the simplest fix is to remove the Supabase variables from
  **Preview** and **Development** only. **Never point Preview at prod.**
- **Production** must show the **prod** project's URL. Don't touch Production here.

---

## Part 4: Delete the cloud dev project (only after a day on local)

Tick all of these first:

- [ ] Part 2.3 counts matched, and the app has worked locally for at least a day
- [ ] The `backup` folder (4 dump files + the logo) is copied off this PC
- [ ] Part 3 is done

Then: dashboard → IMS **dev** project → **Project Settings → General → Delete project**, and type its name.
**This can't be undone, and the project's own backups go with it.** Afterwards, delete
`.env.local.cloud-dev-backup`, because its keys belong to a project that no longer exists.

---

## Part 5: Create Hisab Prod

Dashboard → **New project** in the same organisation:

| Setting           | Value                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| Name              | `Hisab Prod`                                                                                   |
| Region            | The same region as IMS Prod (closest to the stores)                                            |
| Database password | Generate a strong one and store it in your password manager. You'll need it for Hisab's `.env` |
| Compute           | The smallest size; it can be raised later without moving data                                  |

Then, in the new project: **Project Settings → API Keys** → note the **publishable key** and create two **secret
keys**, `vercel-web` and `local-scripts`. Hisab's code already uses the new key format, so it never needs the legacy
`anon` / `service_role` keys. **Don't put any of these into a file yet.** The next step for Hisab is decided
together (see the question at the end).

**Billing:** Pro is charged per organisation and includes compute credits for one small project; each extra project
adds its own compute charge. Check **Organization → Billing** after Part 5. Deleting the dev project in Part 4
removes its charge.

---

## Part 6: The IMS new API keys on the deployed app

This is `SUPABASE-NEW-KEYS-YOUR-STEPS.md`, adjusted for "dev is now local". **The IMS code still reads only the old
names** (`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`), so a code change has to ship first. It will
read the new names and **fall back to the old ones**, so it is safe to deploy before any variable changes.

How Vercel keeps this safe:

- Changing an environment variable does **nothing** to the live site until the next deployment.
- If a deployment misbehaves, **Deployments → the previous production deployment → ⋯ → Instant Rollback** brings the
  old build back in seconds, with the variables it was built with.

The order:

1. **Code change (me):** the app and the `supabase/scripts` read `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and
   `SUPABASE_SECRET_KEY` first, with the old names as fallback. Tested locally against the local stack. You deploy
   it. Nothing changes for users, because Vercel doesn't have the new names yet.
2. **IMS Prod keys (you):** in the **IMS Prod** project → **API Keys**, copy the publishable key and create the
   `vercel-web` and `local-scripts` secret keys (keys doc step 1.1).
3. **Vercel (you):** add `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Production) and `SUPABASE_SECRET_KEY` (Production,
   marked **Sensitive**, the `vercel-web` key). **Leave the old two variables exactly as they are.** Then **Redeploy**
   the latest production deployment (`NEXT_PUBLIC_` values are baked in at build time).
4. **Check prod** with the keys doc's 2.1 list: sign in/out, password reset email and link, an admin action that uses
   the server key, inventory/orders/reports as a normal user. If anything fails, use **Instant Rollback** and send me
   the error.
5. **`.env` (you):** add the same two names with the prod publishable key and the `local-scripts` secret key, so
   `npm run migrate:prod` uses them. Keep the old lines.
6. **Later, unchanged from the keys doc:** wait a day, then JWT signing keys (2.2), then disable the legacy keys (2.3),
   then the clean-up a week later (Part 3). Each "dev first" step there now means "on the local stack first", and
   anything that only exists in the cloud dashboard (JWT signing keys, disabling legacy keys) goes straight to prod,
   one step at a time, with the rollback above ready.
