# Care app · v9 staging

A new application, separate from the previous site and database. No old data, staff identity, clinical schedule, demo record, or credential is included.

## Run checks
- `node --test test/*.test.mjs test/*.test.cjs`
- `node tools/build.mjs`

## Set up a private test deployment before any cutover
1. Use a fresh Supabase project and review/apply `schema.sql` there only. Disable public/self-service sign-ups. Create named accounts through an authorized admin workflow, with a separate account per caregiver, and give each only the appropriate membership.
2. Set the test Netlify branch context’s `ICARE_PILOT_ORIGIN` (exact HTTPS origin, no slash), `ICARE_PILOT_SUPABASE_URL` and `ICARE_PILOT_SUPABASE_PUBLISHABLE_KEY` in its Functions environment. These values are intentionally not included in this code. Do not set them for the production context. Do not copy variables from the original app, expose any service-role secret, or commit an environment file. Set up a separate Git branch/site for testing.
3. With a synthetic test schedule and users, test sign-in, role boundaries, history, late and delegated entry, invalid and duplicate records, session expiration, and sign-out. Test on Papa’s Android and a nurse iPhone. Verify the project can't read old records and contains no real details during test. Remove synthetic data before moving to real care.
4. Have Papa review the actual configured medication schedule before anyone uses it. Keep the existing app and its records available unless Papa explicitly changes that. Take no action from an unconfirmed or disputed record without checking the established care plan.
5. A release is not complete until the hosting build and real authenticated workflows are verified. Do not switch the original care site to this branch until Papa confirms the cutover destination and testing is complete.

The medication logging foundation does not send notifications. Roster-driven delivery, photo uploads, appointment reminders, shared messaging, and historical report imports need their own integration and verification.

## Caregiver roster candidate (disabled on live)
- Apply `care-roster.sql` only to a verified disposable database with the base schema. It starts empty. Do not apply it to the private care database for a trial. The API flag `ICARE_PILOT_ROSTER=true` is honored only at the exact isolated-lab origin; do not turn this on until that lab is wired to a disposable synthetic database. The live handler remains Papa-only and the roster flag is off there.
- In the lab, use a fictional active Papa account with server-controlled `app_metadata.icare_schedule_admin`, two separate fictional nurses, and a second fictional team for isolation testing. In Roster, Papa adds, edits or removes timed shifts in the monthly view. Adjacent handoffs are allowed; overlapping shifts are rejected. A nurse can only confirm their own unexpired shift that Bangkok day. Replacing a nurse or changing the shift time clears that shift’s check-in. Other shift confirmations are retained and stale changes are refused. Month selection is not a bulk roster import.
- Tests: run the JavaScript suite plus `CARE_SMOKE_NPM_PREFIX=/absolute/path/to/test/deps node test/db-embedded-smoke.mjs` after installing `@electric-sql/pglite@0.3.14` into that disposable npm prefix with install scripts disabled. The SQL test uses synthetic rollback-only fixtures. Embedded Postgres does not prove hosted auth or real delivery.
- The Roster tab never records medication or sends alerts. Next release gates: named accounts with individually enrolled devices (no shared PIN), delivery restricted to Papa's two morning slots and the confirmed nurse's phone for remaining slots, tested duplicate and shift-swap behavior in the dispatcher, and a generic 10-minute test notification on a locked iPhone and Android. Keep established reminders in use until verified.

## Therapist check-in candidate
- `therapy.html` is a separate, test-labeled page. The API is disabled by default and can only be enabled explicitly with `ICARE_PILOT_THERAPY=true` on the isolated lab. Use a verified disposable database, apply `care-therapy.sql` after the base schema, then provision fictional login aliases and visits only. The placeholder email login is not the production enrollment design.
- Therapists must not be entered in the medication membership table. Each PT/OT can see only their own appointments for the Bangkok day and log **Arrived**, **On the way**, or a short note. Notes do not replace arrival status. An authorized Papa can separately sign in in the same synthetic test and see the team’s appointment check-ins, without posting for a therapist.
- No hosted appointment schedules, actual therapist sign-ins, outbound messages or alerts are enabled by this branch. The next step is a protected hosted test, then separately approved caregiver enrollment and device alert checks.

## Optional nurse portraits
- In the roster lab only, apply `care-nurse-photos.sql` after `care-roster.sql` in the disposable synthetic database. Do not add real portraits to Git or a preview. Use a consenting nurse's photo only on the approved private deployment.
- Papa selects a nurse under **Roster → Manage nurse photos**. A private smaller JPEG appears under **Notes** only during that nurse's confirmed shift, with initials as the fallback. The picture does not change roster coverage or alerts. Staff without roster-administrator authorization cannot fetch or change portraits.

## Audited record corrections (review only)
Apply `care-record-amendments.sql` only on a disposable workspace after the base and both notes schema files. At the exact isolated lab origin, turn on the feature with `ICARE_PILOT_AMENDMENTS=true` only after migrations and fixture checks. Production stays unchanged. This candidate records corrections to administration date/time and notes, or care-note text/date/time, on a separate append-only table. Deleting hides an entry from active history, keeping a review trail. A deleted dose remains blocked from repeat confirmation, rather than being treated as not given. No bulk delete, no migration of old records and no effective automatic reminders. Test with synthetic data and verify scoped real auth and deployment separately.
