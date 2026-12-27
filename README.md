# SignUp

Lightweight appointment-signup for invited speakers who each reserve an individual date. Other invitees see only whether a date is available, reserved, or unavailable — never names, affiliations, or email addresses.

**Status:** Phase 1 (speaker page and booking) is built and runs locally. Nothing is deployed.  
**Initial use case:** Rutgers Business School, Department of Finance and Economics, Spring 2027 research seminar series.

| | |
|---|---|
| Repository | https://github.com/hoseinmaleki-lab/SignUp |
| Planned deployment | https://hoseinmaleki-lab.github.io/SignUp/ |
| Implementation plan | [Plans/implementation-plan.md](Plans/implementation-plan.md) |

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
Plans/                 The implementation plan
design.md              Visual direction for the interface
src/                   The website (React, Astryx components, Tailwind)
supabase/migrations/   Schema, booking rules and access rules
supabase/functions/    The speaker API; _shared/contract.ts is shared with the website
scripts/               Local tools
tests/                 Unit, database and browser tests
AGENTS.md, CLAUDE.md   Working agreement for coding agents
```

## Privacy and secrets

Keep out of GitHub, frontend bundles, analytics, and logs:

- Speaker names, emails, affiliations, invitation priorities
- Raw invitation tokens (store hashes on the backend)
- Supabase service-role keys and any other privileged credentials

Use `.env.example` as the template. Real `.env` files are gitignored.

## Local development

You need Node 22 or later and Docker.

```sh
npm ci
npm run db:start          # local Supabase, with the seven public dates
npm run db:env            # writes the git-ignored .env.local
npm run dev               # http://localhost:5173/SignUp/
npm run mint-dev-invite   # prints a throwaway invitation link
```

Open the printed link to use the speaker page. The link is a credential: do not save it in a file that git tracks. `npm run db:reset` clears the local database and applies the migrations again.

| Check | Command | Needs local Supabase |
|---|---|---|
| Lint and formatting | `npm run lint` | No |
| Types and production build | `npm run build` | No |
| Unit tests | `npm test` | No |
| Booking rules, races and privacy | `npm run test:db` | Yes |
| Speaker page on phone and desktop | `npx playwright install chromium`, then `npm run test:e2e` | Yes |

The title, welcome text, location, contact and booking deadline are all optional columns on `series`. Until the Phase 2 dashboard exists, set them in SQL.
