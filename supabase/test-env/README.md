# Test app (staging)

A second copy of Hermosa OS for trying updates before they go live (CHRIS, Dec 3, 2026).

- App: Cloudflare Worker `hermosa-os-staging`, built from the git branch `staging`
  (`npx opennextjs-cloudflare deploy --env staging`), with `NEXT_PUBLIC_HERMOSA_ENV=test`
  so every page shows the TEST APP strip.
- Database: its own Supabase project (never the real one). The "Test database" workflow
  applies new files in `supabase/migrations/` on every push to `staging` and records them in
  `private.test_env_migrations`. On an empty database it also loads `supabase/seed.sql` and
  `demo-data.sql` (fake staff, services and three weeks of entries; no real client or staff data).
- `apply.sh` refuses the real project and any database this workflow did not set up.
- `make-me-owner.sql` makes the logins added by hand in the test project owners of the test app.

Flow for every update: branch -> `staging` (test app) -> checked -> `main` + `cloudflare` (live).
