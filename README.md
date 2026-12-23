# TeamBoard

A small team SaaS: workspaces with roles, invitations, kanban boards, realtime updates, file attachments, Stripe subscriptions, and an AI assistant that manages tasks in plain language (typed or spoken).

Built as a portfolio project with **Next.js, TypeScript and Supabase**, with the security model (Row Level Security) designed first and the UI built on top of it.

[![CI](https://github.com/Blazhkomikhail/REPO_NAME/actions/workflows/ci.yml/badge.svg)](https://github.com/Blazhkomikhail/REPO_NAME/actions/workflows/ci.yml)

**Live demo:** https://teamboard-gx7f.vercel.app

Payments run in Stripe **test mode**. Use the test card `4242 4242 4242 4242` with any future expiry date and any CVC. No real money is charged.

## Features

- **Auth**: email and password sign-up and sign-in with Supabase Auth.
- **Workspaces and roles**: create a workspace, manage members and their roles.
- **Invitations**: invite people by email, accept through a link.
- **Boards and tasks**: kanban columns (To do, In progress, Done), assignees, due dates.
- **Realtime**: changes appear on every open screen without a refresh (Supabase Realtime).
- **File attachments**: upload files to a task (Supabase Storage, access controlled by policies).
- **Billing**: Free and Pro plans with Stripe Checkout, Customer Portal and webhooks. The Free plan limits the number of boards.
- **AI assistant**: create, move, assign, reschedule and delete tasks with natural language, with confirmation for destructive actions and per-user daily limits.
- **Voice input**: dictate commands to the assistant in English, Russian or Ukrainian.

## Tech stack

| Area | Tools |
| --- | --- |
| Frontend | Next.js 16 (App Router, Server Actions, Cache Components), React, TypeScript, Tailwind CSS, shadcn/ui |
| Backend | Supabase: Postgres, Auth, Row Level Security, Realtime, Storage |
| Payments | Stripe (Checkout, Customer Portal, webhooks) |
| AI | Vercel AI SDK, Cloudflare Workers AI (`@cf/ibm-granite/granite-4.0-h-micro`), browser Web Speech API |
| Quality | ESLint, `tsc`, Vitest, SQL tests for RLS, GitHub Actions |
| Hosting | Vercel (app), Supabase Cloud (database) |

## Architecture and security

The browser never gets more access than the signed-in user has. Every rule that matters is enforced in the database, not only in the UI.

- **Row Level Security on every table.** Access is decided by workspace membership and role.
- **Explicit grants.** The cloud project does not grant table access automatically. Migrations revoke everything first and grant only what is needed, including column-level grants for sensitive fields.
- **Security definer functions** for operations that must cross RLS (for example accepting an invitation or counting assistant usage). They set an empty `search_path` and check the caller with `auth.uid()`.
- **Composite foreign keys** make it impossible to attach a task to a board of another workspace.
- **The service role key is used only in the Stripe webhook.** It verifies the signature on the raw body, deduplicates events and re-reads the latest subscription from Stripe instead of trusting the event payload.
- **Server Actions validate input with zod** and run as the signed-in user.
- **Billing guards.** Checkout refuses to start when the customer already has an active subscription, and the webhook ignores stale events for a different subscription.

### AI assistant

The assistant is a streaming route handler (`/api/boards/[boardId]/assistant`) with six tools: list tasks, list members, create, update, bulk update and delete.

- **Same permissions as the user.** Every tool runs through the user's own Supabase client, so RLS decides what the assistant may do. It cannot do anything the user could not do by hand.
- **Confirmation for risky actions.** Deleting a task and changing more than one task at once need an explicit Confirm in the chat. Server-side counters stop the model from splitting a mass edit into many single updates to avoid the confirmation.
- **Dates are resolved on the server.** The model only says "friday", "next friday", "in 3 days" or an exact date, and the server computes the calendar date in the user's time zone. Small models are unreliable at date arithmetic. This logic has unit tests.
- **The model cannot invent an assignee.** An assignee is applied only if the user's message names that member.
- **Tolerant tool input.** Tool arguments are validated loosely and normalized on the server, and malformed calls from the model are repaired when possible.
- **Prompt injection.** Task titles, member names and the board name are treated as data in the prompt, the assistant works on the current board only, and all writes go through RLS.
- **Limits.** A per-user daily limit (`ASSISTANT_DAILY_LIMIT`, atomic counter in Postgres, closed to clients), a global kill switch (`ASSISTANT_ENABLED`), capped steps and output tokens, and a friendly message when the limit is reached.
- **Cost.** One request costs roughly 6 neurons on the model above. The Cloudflare free tier gives 10,000 neurons per day for the whole account, which is on the order of a thousand requests a day.

**Voice input** uses the browser Web Speech API, so it costs nothing and needs no server. It works in Chrome, Edge and Safari and is hidden in browsers without support. In Chrome the audio is processed by the browser vendor's speech service.

## Getting started

### Requirements

- Node.js 22 and npm
- Docker (for the local Supabase stack)
- [Stripe CLI](https://stripe.com/docs/stripe-cli) (to receive webhooks locally)
- A Stripe account in test mode (optional, only for billing)
- A Cloudflare account with a Workers AI API token (optional, only for the assistant)

### Run locally

```bash
npm ci
npx supabase start          # starts local Postgres, Auth, Realtime and Storage, applies migrations
cp .env.example .env.local  # then fill in the values, see below
npm run dev
```

Open http://localhost:3000.

To receive Stripe webhooks locally, in a second terminal:

```bash
stripe listen \
  --events checkout.session.completed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted \
  --forward-to localhost:3000/api/stripe/webhook
```

It prints a signing secret. Put it in `STRIPE_WEBHOOK_SECRET`.

`npx supabase db reset` rebuilds the local database from the migrations and **deletes all local data**, including users.

### Environment variables

Never commit `.env.local`.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase API URL. Local: from `npx supabase status` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public (publishable or anon) key |
| `SUPABASE_SECRET_KEY` | Service role key, server only. Locally it is the service role JWT from `npx supabase status` |
| `NEXT_PUBLIC_SITE_URL` | Public URL of the app, used for redirects |
| `STRIPE_SECRET_KEY` | Stripe secret key (test mode) |
| `STRIPE_PRICE_ID` | Price of the Pro subscription |
| `STRIPE_WEBHOOK_SECRET` | Webhook signing secret |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account for Workers AI |
| `CLOUDFLARE_API_TOKEN` | Token with the Workers AI Read permission |
| `ASSISTANT_MODEL` | Workers AI model id, for example `@cf/ibm-granite/granite-4.0-h-micro` |
| `ASSISTANT_ENABLED` | `false` turns the assistant off for everyone |
| `ASSISTANT_DAILY_LIMIT` | Requests per user per day (UTC), default 40 |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run type-check` | Generates route types and runs `tsc --noEmit` |
| `npm test` | Unit tests (Vitest) |

## Testing

- **Unit tests** cover the assistant's date resolution: weekdays, "next friday", days from today, leap years, year boundaries, time zones and the daylight saving change.
- **RLS tests** are SQL files in `supabase/manual-tests/`. Each one creates its own data, checks that the right roles can and cannot read or change rows, and ends with an intentional exception so nothing is committed. They cover workspaces, invitations, boards and tasks, storage, billing and assistant usage. A passing file prints `ERROR: OK: ...`; any `FAIL:` is a real problem.

Run one locally against the Supabase container (the name depends on the project folder):

```bash
docker exec -i supabase_db_<project> psql -U postgres -d postgres < supabase/manual-tests/assistant_usage.sql
```

## CI/CD

GitHub Actions (`.github/workflows/`):

- **CI** runs on every push to `main` and on pull requests. One job runs lint, type-check, unit tests and the production build. A second job starts a local Supabase stack and runs all RLS tests.
- **Keep Supabase alive** calls a tiny public function every two days, because free Supabase projects are paused after a week without activity.

Vercel deploys `main` automatically. Database changes are applied with `npx supabase db push` from versioned migrations in `supabase/migrations/`.

## Project structure

```text
app/                     routes, layouts, Server Actions, API routes (Stripe webhook, assistant)
components/<Name>/       one folder per component: <Name>.tsx and an index.ts that re-exports it
lib/                     Supabase clients, Stripe, shared task logic, assistant (model, prompt, tools, dates)
supabase/migrations/     database schema, RLS policies, grants and functions
supabase/manual-tests/   SQL tests for RLS, run in CI
```

## Known limitations

These are deliberate trade-offs or open items, listed so they are not a surprise.

- **Email confirmation is off.** Sign-up works immediately. A production setup needs custom SMTP and confirmation enabled.
- **Deleting an owner's account leaves its workspace without an owner.** Ownership transfer is not implemented.
- **`avatar_url` is not validated** beyond being a string.
- **Realtime delete events reach every subscriber of the table**, but carry only the task id, so no task content leaks.
- **Files stay in Storage when their task is deleted.** A cleanup job is not implemented.
- **The board limit check is not race-safe.** Two simultaneous requests could create one board over the limit. The assistant usage counter is atomic, the board limit is not.
- **CI cannot catch a missing grant.** The local database grants table access automatically, the cloud project does not, so a missing `grant` shows up only after deploying.
- **The assistant uses a small free model.** English works best. Russian and Ukrainian work, but the model makes more mistakes, and it can misunderstand unusual phrasing. Destructive actions always ask for confirmation.
- **The Cloudflare free quota is shared by the whole account**, so heavy use by many people could exhaust it. The per-user limit and the kill switch exist for this reason.
- **Voice input depends on the browser** (no Firefox support) and on the quality of its speech recognition.

## Roadmap

- End-to-end tests with Playwright
- Custom SMTP and email confirmation
- OAuth sign-in
- Drag and drop between columns
- Avatars