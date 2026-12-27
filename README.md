# SignUp

Lightweight appointment-signup for invited speakers who each reserve an individual date. Other invitees see only whether a date is available, reserved, or unavailable — never names, affiliations, or email addresses.

**Status:** Approved plan; implementation has not started.  
**Initial use case:** Rutgers Business School, Department of Finance and Economics, Spring 2027 research seminar series.

| | |
|---|---|
| Repository | https://github.com/hoseinmaleki-lab/SignUp |
| Planned deployment | https://hoseinmaleki-lab.github.io/SignUp/ |
| Implementation plan | [Plans/implementation-plan.md](Plans/implementation-plan.md) · [docs/plans/implementation-plan.md](docs/plans/implementation-plan.md) |

## Product

Speakers open a personalized invitation link (no account), pick one open date, and get on-screen confirmation. The organizer controls invitations, bookings, confirmation, and a private admin dashboard.

Privacy is a hard requirement: public availability responses contain only date-level status. Do not ship the full booking list to the browser and hide it with CSS.

## Stack (approved)

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Hosting | GitHub Pages (`/SignUp/` project site) |
| Backend / DB | Supabase Edge Functions, PostgreSQL, Auth |
| CI | GitHub Actions |

Shared state lives in Supabase. A frontend-only app cannot prevent double-booking or protect private records.

## Phases

1. **Core application** — Vite/React app, schema and transactional booking, invitation validation, availability and conflict handling.
2. **Administration** — admin auth, invitee/invitation/schedule management, import/export, audit trail.
3. **Deployment** — GitHub Pages + Actions, Supabase project, `/SignUp/` base path.
4. **Testing and launch** — concurrency, authorization, privacy, responsive UI, a test invitee on the deployed app.
5. **Optional later** — automated email, calendar, extra identity checks.

Implement phases 1–4 first. Do not send real invitations or publish participant data without the organizer’s approval.

## Repository layout

```
Plans/                 Approved implementation plan (canonical copy kept here)
docs/plans/            Same plan, plus a short index for agents
src/                   Future Vite + React + TypeScript app (Phase 1)
supabase/              Future schema, migrations, and Edge Functions
AGENTS.md              Working agreement for Codex, Cursor, and Claude
CLAUDE.md              Claude Code entry point
.env.example           Public env var names only — never real secrets
```

This repository currently holds planning and bootstrap files only. Do not invent a full application until Phase 1 work is explicitly started.

## Privacy and secrets

Keep out of GitHub, frontend bundles, analytics, and logs:

- Speaker names, emails, affiliations, invitation priorities
- Raw invitation tokens (store hashes on the backend)
- Supabase service-role keys and any other privileged credentials

Use `.env.example` as the template. Real `.env` files are gitignored.

## Local development

Application scaffolding is not in the tree yet. When Phase 1 starts, this will be a Vite app with a GitHub Pages base path of `/SignUp/`.
