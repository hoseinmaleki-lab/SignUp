# SignUp — Implementation Plan

**Initial use case:** Rutgers Business School, Department of Finance and Economics, Spring 2027 research seminar series  
**Repository:** https://github.com/hoseinmaleki-lab/SignUp  
**Deployment:** https://hoseinmaleki-lab.github.io/SignUp/  
**Status:** Approved plan; implementation not yet started.

## 1. Product goal

Build a lightweight, reusable appointment-signup application. Each invited speaker reserves an individual date rather than voting to find a common meeting time. Other invitees can see which dates remain available and which are reserved, but must never see the identities, affiliations, or email addresses of other speakers. The organizer maintains control of invitations, bookings, and final confirmation.

### Initial seminar dates

All dates are Fridays in 2027. Date-only reservations are sufficient initially; seminar time, location, and visit details can be configured by the organizer.

- February 19
- February 26
- March 5
- March 12
- March 26
- April 2
- April 16

The organizer will invite eight potential speakers for seven dates. Invitations are issued in the organizer's selected priority order, with remaining candidates held until a slot is available. Speaker names and their invitation priorities are operational data and must remain outside the public source repository.

## 2. Speaker experience

Use a clean, responsive Rutgers-themed page displaying the seminar title, a short welcome message, and the seven available dates. Each date clearly displays `Available`, `Reserved`, or `Unavailable`.

- Open a personalized invitation link without creating an account.
- Confirm or enter name, institutional affiliation, and email address privately.
- Select exactly one currently available date.
- Submit the reservation and receive immediate on-screen confirmation.
- Reopen the personalized link to view only the speaker's own reservation.
- Request a change or decline if none of the remaining dates work.
- Display a helpful message if someone else has booked the selected date before submission.
- Work smoothly on phones, tablets, and desktop browsers.

A speaker's action reserves a slot; the organizer subsequently confirms the visit and logistics. Do not transmit the full booking list to the browser and merely hide it with CSS. The public availability response contains only permitted date-level status information.

## 3. Invitation and access management

Use unique, high-entropy, revocable invitation tokens. Store hashes on the backend; keep raw tokens and personal details out of GitHub, frontend bundles, analytics, and logs. Limit each invitation to its own series and one active booking. Personalized links should reveal only the relevant invitee details and reservation after validation. They are bearer credentials: a forwarded link could be used by its recipient, so an optional email verification step can be added later for stronger identity checks.

- Create, activate, revoke, and regenerate invitations.
- Set an invitation/booking deadline if desired.
- Copy an invitation link or personalized email draft to send manually.
- Track invitations as not invited, invited, responded, reserved, confirmed, declined, or on hold.
- Do not send automated emails or invitations in the initial implementation without further approval.

## 4. Private administrator dashboard

Require a signed-in administrator and server-enforced authorization. Signing in alone must not confer organizer privileges.

### Overview

- Show total dates, available dates, active reservations, confirmed bookings and outstanding invitations.
- Identify unfilled dates and potential scheduling conflicts.

### Invitees

- Store name, institution, email, recommending faculty member, original nomination rank and invitation priority as private records.
- Import invitees from Excel or CSV, validate fields, and preview the import before applying it.
- View invitation status; create or revoke personalized links.
- Copy a personalized email draft; leave delivery under the organizer's control.

### Schedule

- Create, edit, block, reopen or remove slots as appropriate.
- View the speaker attached to each reserved or confirmed date.
- Manually reserve a date on behalf of a speaker.
- Confirm, cancel, or reassign reservations, with an audit history.
- Export the schedule and invitation records to CSV/Excel.

### Settings

- Set seminar series title, description, location, contact information, date/time and time zone, and booking deadline.
- Create future series without changing application source code.
- Manage authorized administrators.

## 5. Booking rules and status model

| Organizer status | Meaning | Other speakers see |
|---|---|---|
| Available | No active booking; open for reservation | Available |
| Reserved | A speaker has selected the date | Reserved |
| Confirmed | Organizer has finalized the reservation | Reserved |
| Blocked | Organizer has closed the date | Unavailable |
| Cancelled | Previous booking is cancelled; slot is reopened only if allowed | Available or Unavailable |

Do not automatically expire existing reservations by default. Academic travel requires coordination. The organizer controls release and reassignment. A requested change should not silently release a confirmed date.

Enforce the following in the database and booking transaction:

- One active booking per slot (initial capacity is one speaker).
- One active booking per invited speaker per series.
- Invitations and slots must belong to the same series; token and invitation must be valid and active.
- A slot must be open and within any configured booking window.
- Simultaneous requests for the same slot: exactly one succeeds; the other receives a conflict response and refreshes the available dates.
- Repeat requests or double clicks cannot create extra bookings.
- Administrative actions also obey these constraints; reassignment and cancellation are transactional and recorded.

## 6. Technology architecture (approved)

| Component | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| UI styling | Tailwind CSS |
| Website hosting | GitHub Pages |
| Backend | Supabase Edge Functions and database transactions |
| Database | Supabase PostgreSQL |
| Admin authentication | Supabase Auth |
| Version control | GitHub, existing SignUp repository |
| Deployment | GitHub Actions |

GitHub Pages serves the static frontend, while Supabase provides durable shared state, access control and transactional reservations. Avoid storing state solely in browser local storage. A frontend-only booking app cannot prevent double-booking across devices or protect private participant records.

Use a project-site base path of `/SignUp/`, including correct asset and authentication redirect URLs. The user's existing root GitHub Pages site must remain untouched. Use GitHub Actions to build and deploy the app on the approved branch; avoid placing any privileged Supabase keys into the public JavaScript bundle. Use only the intended publishable configuration in the frontend and keep privileged credentials backend-side.

### Application flow

1. Speaker opens a personalized invitation link.
2. Booking API validates the token and returns that invitee's permitted details plus the public date/availability view.
3. Speaker requests a slot. The backend runs a transaction and enforces uniqueness constraints.
4. The response contains the speaker's own reservation confirmation or a booking conflict.
5. Administrator signs in securely and accesses private operations through authorized API/database policies.

## 7. Data design

| Logical table | Purpose |
|---|---|
| `series` | Seminar series metadata, scheduling/availability rules and deadline |
| `slots` | Series, date/time and time zone, capacity, administrator availability state |
| `invitees` | Private speaker identity and contact information, nominator, ranking and priority |
| `invitations` | Series and invitee, hashed token, status and expiry/revocation metadata |
| `bookings` | Series, slot, invitee, reservation/confirmation state and timestamps |
| `admins` | Authorized organizer identities/roles |
| `audit_log` | Administrative and booking lifecycle changes |

Keep one source of truth for slot availability. Derive reserved status from active bookings rather than duplicating mutable counts unless necessary. Archive past seminar series and allow reuse across future terms.

## 8. Security and privacy

- Private speaker and booking data cannot be accessed by ordinary visitors or unrelated authenticated users.
- Use least-privilege role grants and Row Level Security (RLS); ensure direct API/database requests cannot bypass the booking logic.
- Limit public/speaker responses to slot-level availability and the authenticated invitation's own data; do not return other participants' identities or private booking records.
- Keep token hashes private and implement expiration/revocation. Avoid token leakage through logging, external referrals, and third-party tracking.
- Validate request payloads server-side; implement rate limits against abnormal booking attempts.
- Use explicit admin authorization for all private reads, exports and writes.
- Avoid deployment of secrets, service-role keys, private records, invitation links, or production data in GitHub or build artifacts.
- Store minimal necessary personal information and allow the organizer to remove/archive it when no longer needed.
- Use an error handling flow that is useful to the speaker without disclosing private data.

## 9. Costs and operational considerations

- GitHub Pages: no additional charge with an eligible repository/plan.
- Supabase Free: sufficient database capacity for this small initial use case. Free projects may pause after roughly a week of low activity, so check project status before sending invitations and monitor availability during the booking period.
- Supabase Pro: optional, from $25/month at the time of planning; paid projects are not subject to free-plan inactivity pauses. No paid plan is authorized by this plan.
- Custom domain and automated email service: optional future additions.

The proposed stack supports a lean implementation; no custom dedicated server or additional microservices are planned.

## 10. Development milestones

### Phase 1 — Core application

- Establish Vite/React/TypeScript/Tailwind foundation and responsive design.
- Create database schema, migrations, access policies and transaction-based booking service.
- Implement invitation validation, availability view, date reservation, confirmation and conflict handling.
- Seed the initial seven seminar dates, without storing private invitation data in source control.

### Phase 2 — Administration

- Implement admin login and authorization.
- Provide invitee, invitation, and schedule management.
- Implement import/export and reusable series configuration.
- Implement audit trail and change/cancellation management.

### Phase 3 — Deployment

- Configure GitHub Pages and GitHub Actions in `hoseinmaleki-lab/SignUp`.
- Configure Supabase project, migrations, frontend environment, backend secrets and allowed admin redirect URLs.
- Deploy to the expected `/SignUp/` project site, preserving the existing root site.

### Phase 4 — Testing and launch

- Verify simultaneous requests cannot double-book a slot.
- Verify one active booking per invitee and validity of invitation tokens.
- Verify expired/revoked invitation behavior, blocked dates, cancellation, reopening and reassignment.
- Verify unauthenticated and ordinary authenticated users cannot read names, email addresses, institutions, and booking records through browser or direct API calls.
- Verify administrator authorization and CSV/Excel export.
- Verify mobile, desktop, error and loading states and GitHub Pages paths.
- Verify the deployed application with a separate test invitee before publishing real invitation links; remove test data from the live schedule.

### Phase 5 — Optional future enhancements

- Automated invitation and booking-confirmation emails.
- Reminders, calendar attachments and calendar integration.
- Additional identity verification options.

Implement phases 1–4 first. Do not send invitations or publish participant information without the organizer's approval.

## 11. Acceptance criteria

The MVP is ready when the organizer can create a series with seven dates, import the private invitee list, issue an individual invitation link, permit only one reservation per invitee/date, and view/export private bookings, while other speakers see the complete date list only with aggregate availability statuses. Verify concurrency and unauthorized access against the deployed backend, not merely in local mock data.

## References

- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- GitHub automated deployment: https://docs.github.com/en/get-started/start-your-journey/deploying-your-website-automatically
- Supabase data security: https://supabase.com/docs/guides/database/secure-data
- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase database functions: https://supabase.com/docs/guides/database/functions
- Supabase authentication redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
- Supabase free project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
