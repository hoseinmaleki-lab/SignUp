# SignUp — Implementation Plan (revised draft)

**Status:** Draft for Mahsa’s review. Do not treat this as repo-canonical until she approves and it replaces `Plans/implementation-plan.md`.  
**Initial use case:** Rutgers Business School, Department of Finance and Economics, Spring 2027 research seminar series  
**Repository:** https://github.com/hoseinmaleki-lab/SignUp  
**Deployment:** https://hoseinmaleki-lab.github.io/SignUp/

This draft keeps the original plan’s frozen choices and fills every gap that would otherwise force Codex, Cursor, or Claude to invent product behavior. No speaker names, emails, or invitation priorities appear here or in the repository.

**Canonical file after approval:** `Plans/implementation-plan.md`. `docs/plans/implementation-plan.md` is a copy of that file, not a second source of truth.

---

## Decisions for Mahsa

Items 1–4 below are **decided**. Remaining numbered items are still defaults she can override, or facts only she has.

1. **Reusable personal link** — **Decided:** one reusable personal link per invitee, never single-use. The same URL keeps opening after they reserve, switch, decline, or get confirmed, and after the booking deadline or series archive (those two make the page **read-only**). It works until `expires_at`. The only ways it stops working are organizer **revoke** or **replace** (for example if it was forwarded). The organizer can copy the same link and email draft again at any time, without replacing it. The token is still a bearer secret: anyone who has the URL can act as that invitee until it is revoked, replaced, or expired.

2. **Link expiry** — **Decided:** `expires_at` is always set (NOT NULL). Default is six months after creation, extended if needed so it is never before the series’ last seminar date. The organizer can change it, but not to a time before that last date. If a later slot is added afterward, extend `expires_at` so it still covers the last seminar date.

3. **No identity form** — **Decided:** the link identifies the speaker. Greet them by name and let them pick a date. No name, affiliation, or email fields on the page and none in the booking payload. The organizer corrects details in the dashboard. Speaker APIs return only the invitee fields the page needs (**name**, not email, not affiliation).

4. **Organizer sign-in** — **Decided:** email and password. Accounts are created in the Supabase dashboard (confirmed, with a password). Public sign-up is off. Password resets happen in the dashboard until an email service exists. No magic-link or recovery emails in phases 1–4. Signing in still does nothing until the Auth user is in `admins`.

5. **Invitation link shape** — **Default: hash URL** `https://hoseinmaleki-lab.github.io/SignUp/#/i/<token>`. Speakers see the `#/i/…` fragment. **Tradeoff:** the token never hits GitHub Pages logs or `Referer` headers, and GitHub Pages needs no `404.html` fallback. A prettier `/SignUp/i/<token>` path looks cleaner in email but needs a Pages 404 fallback and leaks the token to the host log if someone opens the link.

6. **Changing a date that is reserved but not yet confirmed** — **Default: speaker switches to another open date themselves** (one transaction; old slot frees only if the new book succeeds). **Tradeoff:** faster for the speaker; the organizer is not in the loop until they confirm. Alternative: every change waits for the organizer.

7. **Declining a reserved (not confirmed) date** — **Default: speaker can decline immediately; slot frees; comment optional.** **Tradeoff:** low friction; the organizer may not learn *why* unless they follow up. Alternative: require a comment. The same personal link still opens afterward; they may pick a date again until the page is read-only.

8. **What the speaker sees after submitting** — **Default: two labels.** After submit: “Reservation received — pending organizer confirmation.” After the organizer confirms: “Visit confirmed.” Other speakers still see only `Reserved`. **Tradeoff:** the invitee knows where they stand; slightly more copy on the page.

9. **Rutgers mark** — **Default: scarlet/gray palette and the series title as text; no logo in the repo unless she supplies an approved asset.** **Tradeoff:** no risk of an unofficial mark; less brand recognition. **Fact she has:** whether she can provide an approved logo file.

10. **Public series copy and deadline** — **Decided:** seminar title, welcome text, location, contact, and booking deadline are all optional. None may be mandatory to create a series, launch, or let speakers sign up. The app must work with all five empty. Columns are nullable. Empty fields are omitted from the speaker page (no blank labels or placeholder text). With no title, the speaker page heading is “Choose your date” and they are still greeted by name. The dashboard uses a fallback label (the slot date range) so untitled series stay distinguishable. The email draft reads naturally with any of them missing. No deadline means booking stays open (the personal link is not the same as the deadline: after a deadline the link still opens, read-only). Timezone remains `America/New_York` unless overridden in Settings.

11. **Who is the first organizer** — **Fact she has:** which email to create in the Supabase dashboard (email + password, confirmed). That email is **not** stored in git. She (or an implementer she directs) creates the Auth user and the `admins` row in the dashboard. Put the password in a password manager.

---

## Frozen (do not change)

- **Stack:** React, TypeScript, Vite, Tailwind CSS; GitHub Pages project site; Supabase PostgreSQL, Edge Functions, Auth; GitHub Actions; existing `hoseinmaleki-lab/SignUp` repo.
- **Privacy:** other invitees see only `Available` / `Reserved` / `Unavailable`. Never names, affiliations, or emails. Do not send the full booking list to the browser and hide it with CSS. Public/speaker API responses are date-level availability plus **that invitation’s own name and booking** — never email or affiliation.
- **Booking constraints:** one active booking per slot; one active booking per invitee per series; uniqueness enforced in the database transaction; concurrent claims → exactly one winner; no auto-expiry of reservations.
- **Email:** no automated emails or invitations in phases 1–4.
- **Path:** Vite `base` is `/SignUp/`. Deploy to `https://hoseinmaleki-lab.github.io/SignUp/`. Do not modify the owner’s root GitHub Pages site (whatever repo currently publishes `https://hoseinmaleki-lab.github.io/`).
- **Cost:** Supabase **Free** only. Pro is not authorized. Free projects may pause after about a week idle — check project status before sending invitations and during the booking window.
- **Scope:** implement phases 1–4 first. Phase 5 is optional. Do not send real invitations or publish participant information without the organizer’s approval.
- **Secrets:** no service-role keys, raw tokens, or personal data in git, logs, client bundles, or analytics.

---

## 1. Product goal

Build a lightweight, reusable appointment-signup application. Each invited speaker reserves an individual date rather than voting to find a common meeting time. Other invitees can see which dates remain available and which are reserved, but must never see the identities, affiliations, or email addresses of other speakers. The organizer maintains control of invitations, bookings, and final confirmation.

### Initial seminar dates

All dates are Fridays in 2027. **v1 slots are date-only** (`date`, not `timestamptz`). Time of day, location, and visit details live on the **series** row (organizer-configured). Series timezone is `America/New_York` unless Mahsa overrides it in Settings.

- February 19
- February 26
- March 5
- March 12
- March 26
- April 2
- April 16

The organizer will consider eight potential speakers for seven dates. Remaining candidates are **manually** placed `on_hold` until a slot is free. The app does **not** auto-activate the next invitation when a slot opens (there is no automated email). Invitation priority is a sort key on the admin invitee table only. Speaker names and invitation priorities stay out of the public source repository.

**Capacity is 1 for MVP.** Do not expose a capacity control. Speaker labels stay Available / Reserved / Unavailable (no “1 of 2 filled”).

---

## 2. Speaker experience

Clean, responsive Rutgers-themed page with the seven dates. Each date shows `Available`, `Reserved`, or `Unavailable`.

The personalized link identifies the speaker. **Greet them by name** and let them pick a date. There is **no identity form**: do not show or collect name, affiliation, or email. The organizer corrects those fields in the dashboard.

Seminar title, welcome text, location, contact, and booking deadline are optional. If a field is empty, omit it entirely — no blank labels, empty headings, or placeholder copy. If title is empty, the page heading is **Choose your date**. If title is set, use it as the heading and do not also show the fallback. Still greet by name either way. Welcome, location, contact, and deadline appear only when set. No deadline means booking stays open. After a deadline (or after the series is archived), the **same link still opens** but the page is **read-only**. The page must work with all five series fields empty.

Front-end design for this page uses **Hallmark, Astryx, Hairline, the 21st.dev MCP, and UNSLOP**. Visual defaults until Mahsa supplies an approved logo: Rutgers scarlet `#CC0033`, gray `#5F5F5F`, white; system UI font stack (`ui-sans-serif, system-ui, sans-serif`). No third-party analytics, tag managers, or social pixels.

- Open the personalized invitation hash link without creating an account. The same URL is reusable, never single-use.
- No account, no identity fields. Greeting uses the name on the invitee record.
- Select exactly one currently available date (when the page is not read-only).
- Submit and see **Reservation received — pending organizer confirmation** (not the organizer’s “Confirmed” state).
- Reopen the **same** link after reserve, switch, decline, or confirm to view only that speaker’s own reservation / status.
- If the booking is still `reserved` (not confirmed) and the page is not read-only: switch to another open date or decline (comment optional).
- If the booking is `confirmed` and the page is not read-only: submit a change or decline **request** only; the date stays taken until the organizer acts.
- After the booking deadline or series archive: view only (own booking and date-level availability). No book, switch, decline, or request.
- After `expires_at`, or if the organizer revoked or replaced the token: the link does not work (`invalid_invitation`).
- If someone else booked the selected date first: show a clear conflict message and refresh availability.
- Work on phones, tablets, and desktop browsers.

A speaker’s successful submit **reserves** a slot. The organizer later **confirms** the visit. Availability in the JSON response is date-level status only.

---

## 3. Invitation and access management

### Token contract (blocker 1)

| Rule | Choice |
|---|---|
| Link | `https://hoseinmaleki-lab.github.io/SignUp/#/i/<token>` (local: `http://localhost:5173/SignUp/#/i/<token>`) |
| Router | React `HashRouter` so GitHub Pages does not need a `404.html` fallback |
| Token | 32 cryptographically random bytes, base64url without padding (~43 characters) |
| Lookup | `sha256(utf8(token))` as `bytea`. Every speaker request is matched on this hash only |
| Copy for the organizer | The token is also stored **encrypted** (AES-256-GCM, random IV, the token hash bound in as additional data), so the same link can be copied again. **The raw token is never stored** |
| Encryption key | `INVITATION_TOKEN_KEY`, 32 random bytes as base64, held **only** in the Edge Function secrets. Never in the database, git, or the website. Losing or changing it does not break any link; those links can no longer be copied and have to be replaced to be copyable |
| Pepper | None for the hash (a 256-bit token is enough) |
| Headers | `Referrer-Policy: no-referrer` on the app; Edge Functions must not log the raw token or the `Authorization`-equivalent body field |

The SPA reads the hash, then **POSTs** the token in the JSON body to Edge Functions. Do not put the token in query strings.

**Reusable, not single-use.** Opening the link, booking, switching, declining, or being confirmed does **not** consume the token. The same URL keeps working until `expires_at`, unless the organizer revokes or replaces it.

Tokens are still bearer credentials: anyone who has the URL can act as that invitee until revoke, replace, or expiry. Stronger identity checks are Phase 5.

### Expiry (`expires_at` always set)

On create (and on replace):

`expires_at = max(created_at + 6 months, end of the series’ last slot date in the series timezone)`

If the series has no slots yet, use `created_at + 6 months`. If a later slot is added or a slot date moves so the last seminar is after `expires_at`, **extend** `expires_at` to cover that last date. The organizer may edit `expires_at`, but not to a timestamp before the last seminar date (when slots exist). `expires_at` is NOT NULL.

Booking deadline (optional on `series`) is a separate clock: after the deadline the link still opens, read-only. Expiry is when the link stops working.

### Organizer actions

- Create, revoke, and **replace** invitations. Replacing **immediately invalidates** the previous hash (use this if a link was forwarded). Allowed while a non-revoked invitation exists, including `reserved` and `confirmed`. The booking (if any) is unchanged; the speaker must use the new URL. The new token gets a fresh `expires_at` per the rule above unless the organizer sets one.
- Edit `expires_at` (must still cover the last seminar date).
- Copy the invitation URL or a personalized email draft (manual send only), **again at any time and without replacing the link**. Only a signed-in organizer can reveal it, and each reveal is written to the audit log without the token.
- Revoking a link, replacing it, or removing the invitee deletes the encrypted copy of the old token in the same transaction.
- Manually set an invitee to `on_hold` or back. **On hold does not revoke the link.** The URL still opens; mutations are blocked until they are taken off hold (same idea as read-only).
- Correct name, affiliation, and email in the dashboard. Those edits change the greeting on the next `invite-session`; they do not mint a new token.

### Email draft template (blocker 7)

Copy to clipboard. Assemble only the lines that have content. Never emit empty placeholders, leftover “for .”, blank “contact” lines, or a hanging comma on the sign-off. The draft must read naturally if title, welcome, location, contact, and/or deadline are missing (including all five empty). Welcome and location are not part of this draft.

**Subject:** `Invitation: {{series_title}}` if title is set; otherwise `Invitation to choose a date`.

**Body, in order:**

- `Dear {{name}},`
- Invite sentence: `You are invited to select a date for {{series_title}}.` if title is set; otherwise `You are invited to select a date.`
- Always:

  ```
  Please open this private link (do not forward it):
  {{invitation_url}}
  ```

- `{{dates_summary}}` — the series dates as a plain list, not who booked them.
- Deadline line only if a deadline is set: `Please respond by {date}.`
- Contact line only if contact is set: `If you have questions, contact {{organizer_contact}}.`
- Sign-off: if contact is set, `Thank you,` plus `{{organizer_contact}}` on the next line; otherwise `Thank you.`

---

## 4. Private administrator dashboard

Require a signed-in organizer and **server-enforced** authorization. Signing in with a password does nothing until the user’s id is in `admins`.

Front-end design for admin screens uses **Hallmark, Astryx, Hairline, the 21st.dev MCP, and UNSLOP**.

### Auth bootstrap (blocker 4)

- Method: **Supabase Auth email + password**. No magic link, no OAuth, no in-app “forgot password” in phases 1–4.
- Public sign-up is **off** (Auth disable sign-ups; the admin UI does not call `signUp`).
- Role: a single role, `organizer`. No viewer role.
- First organizer: a human creates the Auth user in the **Supabase dashboard** (email + password, email already confirmed) and inserts that `user_id` into `admins`. Neither the email nor the password is committed. Use a password manager.
- Later organizers: create their Auth user the same way in the dashboard, then an existing organizer attaches that email/`user_id` in Settings. Settings cannot mint Auth users or send invite/reset mail.
- Password reset: dashboard only until an email service exists. Do not wire `resetPasswordForEmail`.

### Overview

- Counts: total dates, available dates, active reservations, confirmed bookings, outstanding invitations (`invited` with no active booking), invitees `on_hold`, pending change/decline requests.
- Unfilled dates (open slot, no active booking).
- Drop the original “potential scheduling conflicts” phrase. Surface instead: pending change/decline requests, and `on_hold` invitees while any slot is still available.
- Series label: use the title when set. If title is empty, use a fallback such as the slot date range (for example `Feb 19–Apr 16, 2027`) so untitled series stay distinguishable. Do not show a blank title.

### Invitees

Private fields: name, institution, email, recommending faculty, nomination rank, invitation priority. The organizer corrects name, affiliation, and email here; speakers never edit them.

- Import Excel or CSV (schema in §12). Validate, preview, then apply.
- View status; create, revoke, or replace the reusable personal link; edit `expires_at`; copy URL or email draft.
- Manual `on_hold` (link still opens; booking actions blocked).

### Schedule

- Create, edit date, block, reopen, or remove slots. **Refuse to remove a slot that has an active (`reserved` or `confirmed`) booking** — cancel or reassign first.
- See the speaker on each reserved or confirmed date.
- Manually reserve on behalf of an **existing invitee in that series**. This creates a `reserved` booking, counts toward one-active-booking, and does **not** require a live invitation token (admin path).
- Confirm, cancel, or reassign (transactional, audited). Reassign target must be an invitee in the series with no other active booking.
- Export schedule and invitation records (schema in §12).

### Settings

- Series title, welcome text, location, organizer contact, and booking deadline are **all optional**. None is required to create a series, launch, or let speakers sign up. Columns are nullable; empty means omit from the speaker page and email draft. No deadline means booking stays open. Timezone defaults to `America/New_York` and is not one of these five.
- Create additional series without code changes (including with all five empty). Untitled series use the date-range fallback label in the dashboard.
- Attach or remove organizers who **already exist** as Auth users. No email invite from this screen.
- Archive a series: speaker links **keep opening until `expires_at`**, in **read-only** mode. Admin can still export. Do not treat archive as `invalid_invitation`.
- Remove or anonymize invitee personal data (see §8): **revoke** that invitee’s active invitation so the greeting cannot show a blank or leftover name on a still-valid link.

---

## 5. Booking rules and status model (blocker 2)

Three machines. Do not store speaker-facing labels; derive them.

### Slot (stored)

`open` | `blocked`

Cancelled is **not** a slot state.

### Booking (stored)

`reserved` | `confirmed` | `cancelled`

Active = `reserved` or `confirmed`. `cancelled` is terminal and does not occupy the slot.

### Invitation (stored; derived from booking when present)

| Status | Meaning |
|---|---|
| `not_invited` | Invitee exists; no active token |
| `invited` | Active token; no active booking |
| `reserved` | Active booking in `reserved` |
| `confirmed` | Active booking in `confirmed` |
| `declined` | Speaker declined; no active booking |
| `on_hold` | Organizer parked them; existing personal link still opens (mutations blocked) |

**Dropped:** `responded` (opening the link is not a stored status).

### Speaker-facing date label (derived)

| Condition | Label |
|---|---|
| Slot `blocked` | Unavailable |
| Else if an **active** booking exists on that slot | Reserved |
| Else | Available |

Own booking is returned only to the validated invitation. Other speakers never see confirmed vs reserved as different date labels.

### Transitions

**Invitation**

- `not_invited` → `invited` (mint reusable token) or `on_hold`
- `on_hold` → `invited` (or `reserved`/`confirmed`/`declined` if they already had that booking state — taking off hold restores the derived status). On hold does not revoke the token.
- `invited` → `reserved` (book) or `declined` (decline) or `not_invited` (revoke) or `on_hold`
- `reserved` → `confirmed` (organizer) or `declined` (self-decline) or `invited` (organizer cancel) or `on_hold`. Self-change is one transaction that stays `reserved` on the new slot.
- `declined` → `reserved` (they pick a date again on the same link, if not read-only) or `invited` (organizer) or `on_hold`
- `confirmed` → `reserved` is **not** a speaker action; organizer cancel → `invited`; organizer-approved decline → `declined`; organizer-approved reassign moves this invitee to `invited` or `declined` as the organizer chose
- Replace token does not change invitation status; it only invalidates the old hash
- Revoke → no active token (`not_invited` unless they still have an active booking, in which case status stays derived from the booking and the old URL is dead)

**Booking**

- create `reserved` (speaker book, admin on-behalf, or approved change)
- `reserved` → `confirmed` (organizer)
- `reserved` → `cancelled` (speaker decline, speaker successful date switch, organizer cancel)
- `confirmed` → `cancelled` (organizer only, including approved decline/reassign)

### Change and decline (blocker 3)

| Current booking | Speaker action | Effect |
|---|---|---|
| None (`invited` or `declined`) | Book | Transactional reserve (same reusable link) |
| None (`invited`) | Decline | Status `declined`; optional comment stored on the invitation; link still opens |
| `reserved` | Pick a new open date | One transaction: cancel old + insert new `reserved`. If the new date is taken, keep the old booking and return `slot_taken` |
| `reserved` | Decline | Cancel booking, free slot, status `declined`; comment optional |
| `confirmed` | Request change or decline | Insert `change_requests` (`pending`); **do not** free the slot; speaker sees that a request is pending |
| `confirmed` | Direct book/switch/decline | Reject with `change_requires_organizer` |

Organizer on a pending request: approve (then run the same transactional cancel/reassign/decline as admin) or deny. No automated email; the queue is the notification.

### Windows and expiry

- **`invite-session` (open the link):** token hash matches, not revoked, `now < expires_at`. Succeeds after reserve, switch, decline, confirm, after `booking_deadline`, and after series archive. Returns `read_only: true` when the series is archived, `booking_deadline` has passed, or the invitee is `on_hold`.
- **Mutations** (`book`, `change-booking`, `decline`, `request-change`): same token checks **plus** not read-only (not archived, deadline not passed, not `on_hold`); `book`/`change-booking` also need the slot `open`. After deadline or archive, mutations return `booking_closed` — not `invalid_invitation`.
- Organizer confirm / cancel / reassign / approve-request **still work after the deadline** and after archive (admin path).
- Existing reservations do **not** auto-expire when the link expires; the slot stays occupied until the organizer cancels or reassigns. The speaker simply can no longer open the page.

### Concurrency and capacity

- Partial unique index: one active booking per `slot_id`.
- Partial unique index: one active booking per `(invitee_id, series_id)`.
- Isolation: perform inserts/updates inside a single Postgres function/transaction so a conflict on the unique index becomes `slot_taken` or `already_booked`.
- Double-clicks: if the invitee already holds that same slot, return success with the existing booking (idempotent). If they hold a different slot, `already_booked` unless this is a reserved-state change request handled in the same function.

---

## 6. Technology architecture (approved)

| Component | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| UI styling | Tailwind CSS |
| Website hosting | GitHub Pages **project site** from `hoseinmaleki-lab/SignUp` |
| Backend | Supabase Edge Functions + Postgres transactions |
| Database | Supabase PostgreSQL |
| Admin authentication | Supabase Auth email + password (dashboard-created users; public sign-up off) |
| Version control | GitHub, `main` is the integration branch |
| Deployment | GitHub Actions on **`main`** |
| Tests | Vitest (logic/transactions), Playwright (UI) |
| Node | Current Node 22 LTS; package manager **npm** |

GitHub Pages serves the static frontend. Supabase holds durable shared state. Do not store booking state only in `localStorage`. Do not put the service-role key in the JavaScript bundle.

Publishable frontend env (`.env.example` names only):

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Edge Function secrets (set in Supabase; **never** in `.env.example` values or git): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (platform-provided is fine), `SUPABASE_ANON_KEY` if the runtime needs it, and `INVITATION_TOKEN_KEY` (32 random bytes as base64, for the encrypted link copies in §3). Local development generates its own key into a git-ignored file.

Auth **Site URL:** `http://localhost:5173/SignUp/` in development and `https://hoseinmaleki-lab.github.io/SignUp/` in production. Password sign-in does not use email redirect URLs. Do not configure magic-link or recovery redirect URLs until an email service exists (Phase 5). Disable public sign-up on the hosted project.

### Backend split (blocker 5)

- **Browser never talks to tables.** RLS is enabled on every table with **no** `anon` or `authenticated` policies (deny all).
- **All writes and private reads go through `SECURITY DEFINER` Postgres functions** that enforce token-hash or `admins` checks inside the function.
- **Edge Functions** are the only HTTP API. They hash the speaker token or verify the Auth JWT, call those functions, and shape the JSON. They must not run ad-hoc `from('invitees').select('*')` via the service role.
- Speakers: `invite-session`, `book`, `change-booking`, `decline`, `request-change`. `book` body is `{ token, slot_id }` only (no name, affiliation, or email). `invite-session` returns `invitee.name` plus series public fields, date-level availability, own booking / pending request, and `read_only`. It must not return email or affiliation.
- Admins: JWT required + `admins` row; functions for invitees, invitations, slots, bookings, import, export, settings, audit, change-request resolution.

### Application flow

1. Speaker opens `#/i/<token>`.
2. `invite-session` validates the hash (reusable; not consumed) and returns that invitee’s **name** (not email), series public fields, date-level availability, own booking / pending request if any, and `read_only`.
3. Speaker `book`s with `{ token, slot_id }`. Postgres transaction + unique indexes.
4. Response is own reservation or a frozen error code. The same URL still opens afterward.
5. Organizer signs in with email and password and calls admin Edge Functions only.

### API errors (speakers)

Same body shape: `{ "error": "<code>" }`. Do **not** distinguish unknown vs expired vs revoked tokens.

| HTTP | `error` | When |
|---|---|---|
| 401 | `invalid_invitation` | Missing, malformed, unknown, expired, or revoked/replaced token. **Not** used for deadline or archive. |
| 400 | `invalid_request` | Schema/validation |
| 403 | `booking_closed` | Mutation while read-only (deadline passed, series archived, or `on_hold`), or slot blocked |
| 409 | `slot_taken` | Lost the race or date no longer open |
| 409 | `already_booked` | Invitee already has a different active booking and this is not a reserved-state switch |
| 409 | `change_requires_organizer` | Confirmed booking; speaker tried to self-switch or self-decline |
| 429 | `rate_limited` | See §8 |
| 500 | `server_error` | No internal details |

---

## 7. Data design

| Table | Purpose |
|---|---|
| `series` | `title`, `welcome`, `location`, `contact`, and `booking_deadline` are all **nullable** (none required to insert a series). `timezone` (default `America/New_York`), `archived_at` |
| `slots` | `series_id`, `date` (date-only), `status` `open`/`blocked`. No capacity column in v1 |
| `invitees` | Private identity, nominator, rank, priority, `series_id`, unique `(series_id, lower(email))` |
| `invitations` | `series_id`, `invitee_id`, `token_hash`, `token_cipher` (encrypted token, null once revoked or replaced), `status`, **`expires_at` NOT NULL**, `revoked_at`, `declined_comment`, `created_at`. At most one **non-revoked** invitation per invitee. Token is reusable until expiry, revoke, or replace. |
| `bookings` | `series_id`, `slot_id`, `invitee_id`, `status`, `created_at`, `confirmed_at`, `cancelled_at` |
| `change_requests` | `booking_id`, `invitee_id`, `type` `change`/`decline`, `message` (optional), `preferred_slot_id` (optional), `status` `pending`/`approved`/`denied`/`closed` (`closed` when the organizer cancels or reassigns the booking directly), timestamps |
| `admins` | `user_id` (Auth uuid of a dashboard-created user), `email`, `role` (`organizer` only) |
| `audit_log` | `actor_admin_id` or `actor_invitee_id`, `action`, `entity_type`, `entity_id`, `metadata` jsonb **without raw tokens**, `created_at` |

Keep one source of truth for occupancy: **active bookings**. Do not duplicate reserved counts on `slots`.

`audit_log` may contain emails and names (admin-only). Retention: keep until the series is archived, then the organizer may export and delete. Do not log invitation URLs, tokens, token hashes, or encrypted copies. Revealing a link is logged as an action on that invitee.

Archive past series; the same app serves future terms.

---

## 8. Security and privacy

- Ordinary visitors and Auth users who are not in `admins` cannot read invitees, bookings, invitations, or audit rows (deny-all RLS + no table access from the client).
- Speaker responses: slot-level availability + that invitation’s **name** and own booking only. Never email, affiliation, or other invitees.
- Rate limits: 60 `invite-session` requests per IP per minute; 10 `book` / `change-booking` / `decline` / `request-change` attempts per token per 10 minutes; 30 admin mutations per organizer per minute.
- Validate all payloads server-side.
- No third-party analytics in MVP.
- **Link copies:** a database leak alone exposes no links, because the key is not in the database. Someone who holds both the database and the Edge Function secrets could read the live ones.
- **PII removal:** revoke any active invitation first, which also deletes its encrypted token. If the invitee has no booking rows, delete invitee + invitations. If booking history exists, null name/email/institution/nominator (keep the booking row so the slot history remains). Never commit the data that was removed.
- Errors are useful (`slot_taken`, `invalid_invitation`) without leaking whether a token used to be valid or who holds a date.

---

## 9. Costs and operations

- GitHub Pages: no extra charge on an eligible repo.
- Supabase Free: enough for this series. Pause risk after ~1 week idle — unpause/check before inviting.
- Supabase Pro is **not** authorized.
- Custom domain and automated email: Phase 5 / later.
- No dedicated server, no extra microservices.

Local Phase 1 uses `supabase start` (Docker). Hosted project is Phase 3. Do not block Phase 1 on production deploy.

---

## 10. Development milestones

### Phase 1 — Core application (testable without git secrets)

- Vite/React/TypeScript/Tailwind; `base: '/SignUp/'`; HashRouter; Referrer-Policy; Rutgers-themed speaker UI via Hallmark, Astryx, Hairline, 21st.dev MCP, and UNSLOP (setup of those tools is documented elsewhere).
- Schema, deny-all RLS, unique indexes, `SECURITY DEFINER` booking functions, speaker Edge Functions.
- Seed **only** the public series row and seven Friday dates. No invitees in migrations.
- **Dev mint (not in git output):** `npm run mint-dev-invite` against local Supabase creates a throwaway invitee (placeholder display name `Dev Speaker`, placeholder email `dev@localhost`) and **prints the raw token once to stdout**. Do not redirect that output into a tracked file. Tests call the same mint helper in process and keep the token in memory.
- Speaker is greeted by name (no identity form), views availability, reserves with `{ token, slot_id }`, handles conflict, reopens the **same** link after reserve/switch/decline, and (reserved-state) changes or declines.

### Phase 2 — Administration

- Email + password login (no public sign-up, no in-app reset), `admins` checks, admin Edge Functions.
- Invitee / reusable invitation (create, copy again, revoke, replace, edit `expires_at`) / schedule / overview / settings. Organizer edits name, affiliation, email.
- Import/export, email draft, audit, change-request queue, archive (read-only links), PII removal (revokes the link).
- Admin UI via Hallmark, Astryx, Hairline, 21st.dev MCP, and UNSLOP.

### Phase 3 — Deployment

- GitHub Actions on `main`: build with `VITE_SUPABASE_*` from GitHub Actions secrets (publishable values only) and deploy to GitHub Pages **from this repo** as a project site at `/SignUp/`.
- Hosted Supabase Free: apply migrations, deploy Edge Functions, set secrets (including a newly generated `INVITATION_TOKEN_KEY`, with a copy in the organizer's password manager), Site URL `https://hoseinmaleki-lab.github.io/SignUp/`, **disable public sign-up**. No magic-link or recovery redirect URLs until an email service exists.
- First Auth user (email + password, confirmed) and `admins` row via dashboard, not git.

### Phase 4 — Testing and launch

- Vitest: unique indexes, race of two books, one booking per invitee, **same token still valid** after book/switch/decline/confirm, read-only after deadline and archive (`invite-session` 200, mutations `booking_closed`), `invalid_invitation` after expiry/revoke/replace, blocked slot, reserved change, confirmed request-does-not-free, book payload rejects identity fields, `invite-session` omits email.
- Playwright: speaker happy path with greeting and no identity form, conflict, reopen same link, admin import → mint → copy draft (no real send), confirm, export; mobile and desktop. Admin password sign-in; no public sign-up.
- Privacy: anon and a non-admin Auth user cannot read PII via browser or direct API (including email on speaker endpoints).
- **Deployed** backend: repeat concurrency and unauthorized-access checks (not only local mocks).
- One production test invitee, then delete/anonymize that test data (which revokes the test link) before real links go out.

### Phase 5 — Optional

- Automated invitation and booking-confirmation emails.
- Reminders, calendar attachments, calendar integration.
- Extra identity verification (email proof of the invitee).

---

## 11. Acceptance criteria

MVP is ready when the organizer can create the seven-date series, import the private invitee list, issue one **reusable** personal invitation link per invitee, enforce one reservation per invitee and per date, confirm or reassign, and export private bookings — while other speakers see the full date list only with aggregate availability. The same link still opens after reserve, switch, decline, and confirm. After the booking deadline or archive it opens read-only until `expires_at`. Change requests on confirmed dates do not free the slot. Concurrency and unauthorized access are verified against the **deployed** backend.

Creating a series, launching, and speaker signup must succeed with seminar title, welcome, location, contact, and booking deadline **all empty**. Empty fields are omitted (no blank labels). With no title, the speaker page heading is “Choose your date,” the speaker is still greeted by name, and the dashboard still identifies the series (date-range fallback). With no deadline, booking stays open. The email draft remains readable with any of the five missing.

The speaker page has no identity form. Booking does not send name, affiliation, or email. Speaker APIs do not return email. Organizers sign in with email and password; there is no public sign-up.

---

## 12. CSV / Excel contract (blocker 6)

### Import (invitees)

Header row, case-insensitive. UTF-8 CSV or `.xlsx`.

| Column | Required | Notes |
|---|---|---|
| `name` | yes | Display name |
| `institution` | yes | |
| `email` | yes | Unique per series, case-insensitive |
| `recommending_faculty` | no | |
| `nomination_rank` | no | Integer if present |
| `invitation_priority` | no | Integer if present; admin sort only |

- Preview: each row is `new`, `update` (matched on email in this series), or `error`.
- Duplicate emails **inside the file** → entire commit rejected.
- Any `error` row → entire commit rejected (all-or-nothing).
- `update` refreshes name, institution, nominator, rank, priority. It does **not** mint, revoke, or change tokens.
- Import never creates invitations.

Do not commit import files that contain real people.

### Export

`date, slot_status, booking_status, name, institution, email, recommending_faculty, nomination_rank, invitation_priority, invitation_status, reserved_at, confirmed_at`

---

## 13. Phase 1 testability (original gap 8)

Agents must be able to exercise booking **before** the admin UI and **before** production:

1. `supabase start` + migrations seed seven public dates.
2. `npm run mint-dev-invite` prints a token (stdout only).
3. Open `/SignUp/#/i/<that token>` on the Vite dev server.
4. Vitest uses the mint helper; Playwright can mint in `globalSetup` and never write fixtures containing tokens.

Production minting is the Phase 2 admin “create invitation” action, which stores the token hash and the encrypted copy. The raw token leaves the server only through the audited reveal that the copy/draft UI calls, right after creation and whenever the organizer copies the link again.

---

## References

- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- GitHub automated deployment: https://docs.github.com/en/get-started/start-your-journey/deploying-your-website-automatically
- Supabase data security: https://supabase.com/docs/guides/database/secure-data
- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase database functions: https://supabase.com/docs/guides/database/functions
- Supabase authentication redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
- Supabase free project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- Supabase Auth passwords: https://supabase.com/docs/guides/auth/passwords
- Supabase built-in auth email limits: https://supabase.com/docs/guides/auth/auth-smtp
