<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->

# TeamBoard

Learning project: a small team SaaS (workspaces, boards, tasks) built with Next.js + Supabase.

## Stack
- Next.js 16 (App Router, no `src` folder), React, TypeScript
- Tailwind + shadcn/ui (Radix)
- Supabase: Postgres, Auth, Storage, Realtime; client via `@supabase/ssr`
- Local dev: `npm run supastart` / `npm run supastop` (requires Docker)

## Rules
- Schema changes only through migration files in `supabase/migrations`.
- Client code uses only the anon key and relies on RLS.
- The service-role key lives only on the server and is used only for webhooks. Never in client code, never in git.
- On the server, protect pages and data with `getClaims()`; use `getUser()` only when fresh user data from the Auth server is needed. Never trust `getSession()` or data coming from the client.
- Never disable RLS on any table.
- Secrets go in `.env.local`, which is gitignored.
- Before writing code: give a short plan and wait for approval. Keep steps small, one commit per step.
- Next.js and Supabase APIs change: when unsure, check the current documentation instead of relying on memory.
- Cache Components is enabled: any access to request data (`cookies()`, `headers()`, Supabase `createClient()` on the server) must happen inside a `<Suspense>` boundary. Run `npm run build` before pushing.
- Every migration that creates a table must `revoke all` on it from `anon, authenticated` and then grant explicitly (column-level where needed). Local Supabase auto-grants privileges, the cloud project does not.
- Components live in `components/<PascalCaseName>/<PascalCaseName>.tsx` with an `index.ts` re-export.

## Commands
- `npm run dev`: start the app
- `npm run lint` and `npx tsc --noEmit`: run before every commit
