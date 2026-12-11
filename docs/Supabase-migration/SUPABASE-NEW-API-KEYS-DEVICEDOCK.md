# DeviceDock: move to Supabase's new API keys (and, optionally, dev to local)

Written 2026-12-11. This doc applies the general playbook (`SUPABASE-NEW-API-KEYS-PLAYBOOK.md`) to this repo. It follows
the same approach as `SUPABASE-DEV-TO-LOCAL-AND-HISAB-PROD.md`, which was written for the IMS. Hisab-specific parts are
left out.

**Goal:** DeviceDock stops depending on the legacy `anon` and `service_role` keys before Supabase removes them. Nothing
breaks along the way, and every step can be rolled back.

---

## 0. When is this happening?

| Date                  | What happens (source: Supabase docs and GitHub discussion #29260)                                                                                                 |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2024-09-12            | Change announced                                                                                                                                                  |
| 2025-06-17            | New keys (`sb_publishable_…`, `sb_secret_…`) available on **all** projects                                                                                        |
| Nov 2025 (as planned) | New and restored projects no longer get legacy keys; monthly reminders to migrate                                                                                 |
| **Early 2027**        | Legacy `anon` / `service_role` keys removed. The current docs say "early 2027"; the 2024 announcement said "late 2026, TBC". **No exact day has been published.** |

Today is 2026-12-11, so removal could be weeks away. Treat this as **due now**. Until you disable them, the legacy keys
keep working, so the migration can be done calmly. It just shouldn't wait.

**What changes for us:** the two keys are **renamed and reformatted**. Our database, RLS, users and sessions stay as
they are.

| Old (legacy, JWT)                           | New                                                         | Where it may be used          |
| ------------------------------------------- | ----------------------------------------------------------- | ----------------------------- |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` (`eyJhbG…`) | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | Browser + server, RLS applies |
| `SUPABASE_SERVICE_ROLE_KEY` (`eyJhbG…`)     | `SUPABASE_SECRET_KEY` (`sb_secret_…`)                       | Server only, bypasses RLS     |

Two behaviours are new. A secret key sent from a browser is **rejected with 401**, because Supabase checks the
User-Agent. The new keys are also **not JWTs**, so they can't be decoded or used as a user token.

---

## 1. What in this repo uses the legacy keys (checked 2026-12-11)

| File                                                                                         | Key used                        | Change needed                          |
| -------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------- |
| `src/lib/supabase/client/browser.ts`                                                         | anon                            | read publishable, fall back to anon    |
| `src/lib/supabase/client/server.ts`                                                          | anon                            | same                                   |
| `src/lib/supabase/middleware.ts`                                                             | anon                            | same                                   |
| `app/auth/callback/route.ts`                                                                 | anon                            | same                                   |
| `app/api/auth/company-signup/route.ts`                                                       | anon + service_role (env check) | same, for both                         |
| `src/lib/supabase/client/admin.ts`                                                           | service_role                    | read secret, fall back to service_role |
| `supabase/scripts/migrate.ts`                                                                | service_role                    | same                                   |
| `supabase/scripts/seed.ts`, `seed-inventory.ts`, `seed-super-admin.ts`, `reset-inventory.ts` | service_role                    | same                                   |
| `scripts/verify-schema.ts`                                                                   | anon                            | same                                   |
| `README.md`, `docs/PROJECT_GUIDE.md`                                                         | docs only                       | update the variable names              |

Nothing in the repo is affected beyond that list. These were checked:

- **No Edge Functions**, so there's no `verify_jwt` problem.
- **No `pg_net` / database webhooks / cron jobs** that send a key. The only `service_role` in `supabase/migrations`
  is a Postgres **role** name in a `GRANT` (047). That is a role, not the key, and it doesn't change.
- Storage uses the `company-logos` bucket through the normal clients, so the client change covers it.

Environment files today: `.env` (cloud **dev** project) and `.env.prod` (cloud **prod** project). Both hold only the
legacy keys, and neither has `DATABASE_URL`. Production runs on Vercel.

Package versions: `@supabase/supabase-js` 2.89.0 already accepts the new keys. `@supabase/ssr` is at 0.5.2. It passes
the key through to supabase-js, so it works too, but step 2.1 upgrades it to the current `0.x` as a precaution and
tests it.

---

## 2. The plan

Every step before 2.7 is additive: old variables stay where they are, so rolling back is always possible.

### 2.1 Code change (Claude, one PR, then you deploy)

1. Add `src/lib/supabase/env.ts` with three small getters:
   - `getSupabaseUrl()`
   - `getSupabasePublishableKey()`, which reads `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `getSupabaseSecretKey()` (server-only), which reads `SUPABASE_SECRET_KEY ?? SUPABASE_SERVICE_ROLE_KEY`

   **Gotcha:** Next.js only inlines `NEXT_PUBLIC_*` values into the browser bundle when the code writes
   `process.env.NEXT_PUBLIC_X` literally. The getter must spell both names out literally; it can't use
   `process.env[name]`.

2. Use the getters in every file in the table in section 1, and update the "missing env" error messages to name both
   variables.
3. Scripts in `supabase/scripts` and `scripts/` use the same fallback, through a relative import or an inline `??`.
4. Optionally bump `@supabase/ssr` to the current `0.x`.
5. Update `README.md` and `docs/PROJECT_GUIDE.md` to show the new names, noting that the old ones still work.
6. Verify: run `npm run lint` and `npx tsc --noEmit`, then sign in, sign out, reset a password, sign up a company,
   use the admin pages and check inventory/orders. First test with **only the old variables**, which proves the fallback
   works, then with **only the new ones**.

Deploying this changes nothing for users, because Vercel doesn't have the new names yet.

### 2.2 Dev project keys (you)

Supabase dashboard → **dev** project → **Settings → API Keys → "Publishable and secret API keys"** tab → **Create new
API keys** if the button shows. Then:

- copy the **publishable** key (`default`);
- create two **secret** keys named `vercel-web` and `local-scripts`, so you can revoke one without the other.

Add these lines to `.env`, keeping the old lines for now:

```
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...        # the local-scripts key
```

Run `npm run dev` and repeat the checks from 2.1. If you take the local-dev option (section 3), this step is replaced
by the keys that `supabase status` prints.

### 2.3 Prod project keys (you)

Do the same in the **prod** project: copy the publishable key and create `vercel-web` and `local-scripts`. Add both
new lines to `.env.prod`, using the `local-scripts` secret.

### 2.4 Vercel (you)

Vercel → DeviceDock → **Settings → Environment Variables**:

- add `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Production);
- add `SUPABASE_SECRET_KEY` (Production, marked **Sensitive**, the `vercel-web` key);
- **leave the old two exactly as they are**;
- **Redeploy** the latest production deployment, because `NEXT_PUBLIC_` values are baked in at build time.

Changing a variable does nothing to the live site until the next deploy. If a deploy misbehaves, go to **Deployments
→ previous production deployment → ⋯ → Instant Rollback**.

If Preview / Development point at the dev project, add the dev values there too.

### 2.5 Check prod

Check each of these on the live site:

- sign in and sign out;
- the password reset email and its link;
- a company signup;
- an admin action (it uses the secret key);
- inventory, orders and reports as a normal user;
- uploading a company logo.

If anything fails, use Instant Rollback and send Claude the error text, not the keys.

### 2.6 Wait at least a day

Open **Settings → API Keys** in both projects. The legacy keys' "last used" information should stop moving once
nothing uses them.

### 2.7 Disable the legacy keys (dev first, then prod)

Dashboard → **Settings → API Keys** → legacy tab → **Disable** the `anon` and `service_role` keys. Start with dev, use
the app for a day, then do prod. The docs say this is **reversible**: they can be re-enabled if a missed client turns
up.

### 2.8 Clean up (a week later)

Do these once the week has passed:

- remove `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from `.env`, `.env.prod` and Vercel, then
  redeploy;
- Claude removes the fallbacks from `src/lib/supabase/env.ts` and the scripts.

### 2.9 Optional, separate: JWT signing keys

These are not needed for the key removal. **Settings → JWT Keys** → migrate from the legacy shared JWT secret to
asymmetric signing keys. This is a separate migration. Do it after 2.8, dev first. Afterwards the server can verify
users locally with `supabase.auth.getClaims()` instead of a network call to `getUser()`, which would speed up the
middleware. That code change is optional and can come later.

---

## 3. Optional: move the dev database to a local Supabase stack

This is what the IMS did, to stop paying for a second cloud project. **Decide whether you want it.** The key migration
above doesn't depend on it. If you go ahead, do it **before** 2.2, and the dev keys come from `supabase status`
instead of the dashboard.

DeviceDock specifics, compared with the IMS doc:

- Stack folder: `D:\Projects\supabase-local\devicedock-dev`, outside the repo, so the CLI never re-runs the 51
  migrations on top of the restored data.
- Ports: use **563xx** (API `56321`, DB `56322`, Studio `56323`, Mailpit `56324`), because the IMS stack uses 553xx and
  Hisab uses 543xx.
- `auth.site_url` = `http://localhost:3000`, plus the redirect URLs the app uses (`/auth/callback`, `/auth/confirm`).
- Data: dump roles, schema and data with `npx supabase db dump`, plus a `pg_dump -Fc` safety copy. You need the dev DB
  connection string from **dashboard → Connect**, because it isn't in `.env` today.
- Storage: download the files in the `company-logos` bucket by hand and re-upload them to the same paths, because a
  database dump doesn't include files.
- Cron jobs: none to check.
- Email templates: `supabase/email-templates/confirm-email*.html`. Point the local config at them if you want the same
  look in Mailpit.
- Env: create `.env.local` for the local stack. `migrate.ts` and the seed scripts already load `.env.local` **before**
  `.env`. Next.js also gives `.env.local` priority, so the cloud `.env` remains as a fallback copy.
- Delete the cloud dev project only after a day on local, with the backup copied off this PC. Same rules as IMS Part 4.

The full step-by-step is Part B of the playbook.

---

## 4. Status

- [x] 2.1 code change, done 2026-12-11 (`src/lib/supabase/env.ts`, `env.server.ts`; `@supabase/ssr` not bumped; tested with legacy-only and new-only variables). Deploy pending.
- [ ] 2.2 dev keys
- [ ] 2.3 prod keys
- [ ] 2.4 Vercel + redeploy
- [ ] 2.5 prod checked
- [ ] 2.6 waited a day
- [ ] 2.7 legacy keys disabled (dev, then prod)
- [ ] 2.8 clean-up
- [ ] 2.9 JWT signing keys (optional)
- [ ] 3 dev to local (optional, not decided)
