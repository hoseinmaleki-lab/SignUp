# Agent working agreement

This repository is the SignUp appointment-signup app. Read `Plans/implementation-plan.md` (also copied at `docs/plans/implementation-plan.md`) before changing product behavior.

## What this is

Invited speakers each reserve one seminar date. Other speakers see `Available`, `Reserved`, or `Unavailable` only. Identities, affiliations, and emails are private to the organizer.

Initial series: Rutgers Business School Finance and Economics research seminars, Fridays in Spring 2027. Date-only reservations are enough for v1.

## Stack

React + TypeScript + Vite + Tailwind CSS. GitHub Pages at `/SignUp/`. Supabase (PostgreSQL, Edge Functions, Auth) for shared state and admin sign-in. GitHub Actions for deploy.

Do not store booking state only in `localStorage`. Do not put privileged Supabase keys in the frontend bundle.

## Current state

Planning and repo bootstrap only. Implementation has not started. Do not scaffold a full Vite/Supabase app unless the task is Phase 1 implementation.

## Layout

| Path | Role |
|---|---|
| `Plans/` | Approved implementation plan (keep this folder) |
| `docs/plans/` | Plan index + the same plan for docs-oriented agents |
| `src/` | Future frontend (placeholder until Phase 1) |
| `supabase/` | Future backend schema and functions (placeholder until Phase 1) |
| `.env.example` | Publishable env names only |

## Hard rules

- Conventional commits (`feat`, `fix`, `chore`, `docs`, `refactor`, `test`).
- No secrets, service-role keys, invitation tokens, or personal data in git, logs, or client bundles.
- Speaker names and invitation priority stay outside this public repository.
- Public/speaker API responses: date-level availability plus the validated invitee’s own data only.
- Booking uniqueness is enforced in the database transaction, not in the UI.
- GitHub Pages base path is `/SignUp/`. Do not disturb the owner’s root GitHub Pages site.
- Do not send automated emails in the initial implementation.
- Do not deploy production invitations without organizer approval.

## Git

Default integration branch: `main`. Feature work uses a task branch, not direct commits to `main`, once implementation is underway.

This bootstrap commit is the exception: it replaces the empty GitHub README on `main`.
