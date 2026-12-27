# SignUp

Lightweight appointment-signup for invited speakers who each reserve an individual date. Other invitees see only whether a date is available, reserved, or unavailable — never names, affiliations, or email addresses.

**Status:** The speaker page, booking, organizer dashboard and deployment workflow are built. Nothing is deployed yet.  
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
supabase/functions/    The speaker and organizer APIs; the contracts in _shared/ are shared with the website
scripts/               Local tools, and the deployment steps in deploy/
.github/workflows/     Checks on pull requests, and deployment from main
tests/                 Unit, database and browser tests
AGENTS.md, CLAUDE.md   Working agreement for coding agents
```

## Privacy and secrets

Keep out of GitHub, frontend bundles, analytics, and logs:

- Speaker names, emails, affiliations, invitation priorities
- Raw invitation tokens, and the key that encrypts the stored copies
- Supabase secret keys, access tokens and any other privileged credentials

Use `.env.example` as the template. Real `.env` files are gitignored.

## Local development

You need Node 22 or later and Docker.

```sh
npm ci
npm run db:start          # local Supabase, with the seven public dates
npm run db:env            # writes the git-ignored .env.local
npm run dev               # http://localhost:5173/SignUp/
npm run mint-dev-invite   # prints a throwaway invitation link
npm run create-dev-organizer   # prints a throwaway organizer account
```

Open the printed link to use the speaker page. The link is a credential: do not save it in a file that git tracks. `npm run db:reset` clears the local database and applies the migrations again.

| Check | Command | Needs local Supabase |
|---|---|---|
| Lint and formatting | `npm run lint` | No |
| Types and production build | `npm run build` | No |
| Unit tests | `npm test` | No |
| Booking rules, organizer rules, races, privacy and the backend check | `npm run test:db` | Yes |
| Speaker page and dashboard on phone and desktop | `npx playwright install chromium`, then `npm run test:e2e` | Yes |

## Organizer dashboard

Open http://localhost:5173/SignUp/#/admin and sign in with the account that `npm run create-dev-organizer` printed. The title, welcome text, location, contact and booking deadline are set under Settings, and all five are optional.

**Importing people.** Use a `.csv` (UTF-8) or `.xlsx` file with the headings `name`, `institution` and `email`, and optionally `recommending_faculty`, `nomination_rank` and `invitation_priority`. The dashboard shows what each row would do first. One bad row stops the whole import. Someone already on the list is matched by email and updated: a blank cell clears an optional detail, and a column that is not in the file is left alone. Never commit a file with real people in it.

**Links.** Each invitee has one link that works until it ends, is revoked or is replaced. An organizer can copy the same link and email draft again at any time, and the activity list records each time. The database holds a hash of the token and an encrypted copy. The key, `INVITATION_TOKEN_KEY`, is kept only in the Edge Function secrets and the GitHub Actions secrets.

The app does not send email or reset passwords, and the recovery email that Supabase offers does not work with it. To replace a forgotten password, delete the account in Supabase under Authentication > Users and create it again. Another organizer then adds it under Settings. If there is no other organizer, run the deployment again.

## Deployment

Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): the tests, then the sign-in settings, migrations, link key and Edge Functions, then a check of the live backend, and only then the website. If any step fails, the website that is already online stays as it is. Until the settings below exist, the run stops after the tests, says what is missing, and still passes.

A migration goes live shortly before the functions and website that use it, so it must also work with the previous version of both.

### One-time setup

1. Create a Supabase project on the Free plan.
2. In GitHub, under Settings > Pages, set Source to **GitHub Actions**.
3. Under Settings > Secrets and variables > Actions, add three repository secrets:

| Secret | Value |
|---|---|
| `SUPABASE_PROJECT_ID` | The 20 letters after `/project/` in the dashboard address |
| `SUPABASE_ACCESS_TOKEN` | A [personal access token](https://supabase.com/dashboard/account/tokens) limited to this project, with the permissions below |
| `INVITATION_TOKEN_KEY` | 32 random bytes as base64, for example from `openssl rand -base64 32`. Keep a copy in a password manager |

4. In Supabase, under Authentication > Users, create the first organizer's account with a password and a confirmed email.
5. In GitHub, open Actions > Deploy and choose **Run workflow**.

| Token permission | Access | Used for |
|---|---|---|
| Project settings | Read and write | Supabase requires it to change the sign-in settings |
| Database | Read and write | Migrations, the first organizer, the backend check |
| Connection pooling | Read only | GitHub's machines reach the database through the pooler |
| API keys | Read only | Finding the publishable key |
| Auth config | Read and write | Sign-in settings |
| Edge Functions | Read and write | Deploying the functions |
| Edge function secrets | Read and write | Storing the link key |

This token can change or delete the project, so give it an expiry date. The website does not use it. When it expires, only new deployments stop.

### How it behaves

- **Sign-in settings** are in [`scripts/deploy/configure-auth.ts`](scripts/deploy/configure-auth.ts), and each deployment puts them back. Do not change them in the Supabase dashboard.
- **The link key** is stored in Supabase once. The workflow refuses a different one, because it could not open the links already stored. If the key is lost, existing links still work, but they cannot be copied again until they are replaced.
- **The first organizer** is added when there is no organizer yet and exactly one confirmed account. Later organizers get an account the same way and are added in the dashboard, under Settings.
- **The backend check** creates no people, accounts or bookings. It confirms that unknown links and signed-out callers are refused, that sign-up is closed, that browsers cannot read the tables, and that the rate limit sees a caller's real address even when the caller sends a false one.
- **The root site** is not touched. The workflow can publish only this repository's own Pages site.

Supabase pauses a Free project after about a week with very little activity, and emails a warning first. **Resume project** in the Supabase dashboard brings it back. The Free plan has no backups to download, so export the CSV files from the organizer dashboard regularly.
