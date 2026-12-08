# Plan: Settings

Status: **phases 1 to 4 built**. The migrations of phases 1 and 2 are on the dev
project; phases 3 and 4 have none. Before deploying phase 3, the recovery
template and its redirect URL go into the hosted project ([Rollout](#rollout)),
and no real reset email has been sent yet. Export has not been tried on a large
account. The app isn't deployed and the screenshots aren't re-captured.
Decisions 1 and 8 to 12 are agreed; 2 to 7 are proposals that haven't been
discussed (phases 1 to 3 follow 2 to 7).

`/settings` draws more than it does: apart from Appearance, its controls are
disabled and marked **Coming soon**. This plan makes them work, one at a time,
each shippable on its own:

1. **Default recording language** ([phase 1](#phase-1-default-recording-language)).
2. **Display name** ([phase 2](#phase-2-display-name)).
3. **Change and reset password** ([phase 3](#phase-3-passwords)).
4. **Export my data** ([phase 4](#phase-4-export)).
5. **Delete account** ([phase 5](#phase-5-delete-account)).

The Plan cards stay a placeholder behind `enable_plan`: payments are not part of
this ([usage limits plan](usage-limits-and-planner-implementation.md#usage-limits),
L8).

## Today

| Control | Now | Code |
| --- | --- | --- |
| Default language | Disabled, fixed on English. The new recording dialog also starts on `en` every time. | `PlaceholderSettings.tsx`, `NewRecordingModal.tsx` |
| Display name, Save | Disabled. The name shown comes from sign-in metadata (`profileFromUser()` in `lib/dashboard.ts`), **not** from `profiles.full_name`, which is written at sign-up and never read. | `AccountSection.tsx` |
| Email | Works (read-only). | |
| Change password, Forgot password? | Disabled. The app has no password reset anywhere, signed in or out. `/auth/confirm` already accepts `type=recovery`. | `PlaceholderSettings.tsx`, `AuthProvider.tsx` |
| Export | Disabled. | |
| Delete account | Disabled, although the privacy page and terms say it can be done in the app. Every table already cascades from `auth.users`. | |
| Appearance | Works, kept per browser. | `AppearanceSettings.tsx` |

Outside settings, but fixed in phase 1: the recording page shows `ja`, `es`, `fr`
or `de` instead of the language's name (`languageBadge()` in `lib/dashboard.ts`).
Recording cards show no language.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Where the default language is kept | In the account (`profiles.default_language`), so it is the same on every device. The theme stays per browser. |
| 2 | Choosing another language for one recording | Changes only that recording, in the dialog or while recording. The default changes only in settings. |
| 3 | Saving a setting | The language saves on choosing. The name has a **Save** button. Both say so, or show why not. |
| 4 | Where the name is kept | `profiles.full_name`. Not sign-in metadata, which Google overwrites at the next sign-in. |
| 5 | An empty name | Goes back to the name from sign-in, or the start of the email. |
| 6 | Accounts without a password (Google only) | The Password row says they sign in with Google and has no buttons. |
| 7 | Changing a password | Asks for the current one, and signs out the other devices. |
| 8 | Forgot password | Also on the sign-in form: someone who is locked out can't reach settings. |
| 9 | Export format | One Markdown file: each recording with its folder path, date, language, summary and transcript. Readable, and needs no dependency. |
| 10 | What is exported | Recordings outside Trash. Not chats or Planner items. |
| 11 | Confirming account deletion | A dialog where the user types their email. |
| 12 | After deletion | Immediate and permanent, with no Trash. |

## Phase 1: default recording language

### Storage

One new migration, `supabase/migrations/<timestamp>_default_language.sql`:

- `profiles.default_language text not null default 'en'`, checked against the
  same 5 codes as `recordings.language`.
- A `profiles` row for any user without one.

Users can already read and update their own profile row, so no new policy.

### App

| Area | Change |
| --- | --- |
| `src/server/queries.ts` | `loadProfile()`. A failed read falls back to English and never blocks the app. |
| `(app)/layout.tsx`, `UserDataProvider`, `UserDataContext` | The profile carries `defaultLanguage`. |
| `src/lib/validation.ts` | A schema for the setting, using the supported codes. |
| `src/server/actions/profile.ts` (new) | `setDefaultLanguage`. |
| `src/components/settings/` | `RecordingSettings` becomes a working select, wired in `(app)/settings`. No badge. |
| `NewRecordingModal.tsx`, `DashboardScreen.tsx` | The dialog starts on the default and returns to it when closed. |
| `lib/dashboard.ts` | `languageBadge()` gives the language's name for every supported code, using `getLanguageLabel()`. |

Resuming a recording keeps that recording's language. The offer to download an
offline speech pack already follows the language chosen in the dialog.

**Tests:** the action (signed out, unsupported code, database error); another
user can't read or change the setting; the check refuses other codes; e2e: choose
Japanese, reload, the new recording dialog has it selected and the recording is
created as `ja`, and its page says Japanese; the name of every supported
language; keyboard and 390 px. Also `supabase/schema.sql`,
`database.types.ts`, `rls_isolation.test.sql` (raise `plan()`), and
`docs/agents/` (`database.md`, `recording.md`, `ui.md`, index).

**Done when** `pnpm test:db`, `pnpm typecheck && pnpm lint && pnpm test` and the
affected e2e specs pass.

## Phase 2: display name

One new migration: `profiles.full_name` is at most 100 characters (longer ones
are cut first, and `handle_new_user_profile` cuts too, so a sign-up can't fail on
it).

| Area | Change |
| --- | --- |
| `loadProfile()`, `lib/dashboard.ts` | The name is `full_name`, else what `profileFromUser()` gives today. |
| `profile.ts`, `validation.ts` | `setDisplayName`: trimmed, at most 100, empty allowed. |
| Account section | The field and **Save** work. Sidebar, initials and greeting follow without a reload. |
| `Dashboard.tsx` | Takes the first name from the profile only. |
| Privacy page | A name you set is stored. |

The Password row keeps its **Coming soon** until phase 3.

**Tests:** which name wins; the action; e2e: rename, see it in the sidebar and
greeting, reload, clear it.

## Phase 3: passwords

No migration. Auth calls run in the browser, as sign-in does.

| Area | Change |
| --- | --- |
| `AuthProvider`, `useAuth` | `changePassword` (checks the current one with `signInWithPassword`, then `updateUser`, then signs out other sessions), `requestPasswordReset`, `setNewPassword`. Captcha token where Supabase wants one. |
| Account section | A change password dialog: current, new, repeat. **Forgot password?** sends the email. Hidden for Google-only accounts (`app_metadata.providers`). |
| `LandingPage.tsx` | **Forgot password?** on the sign-in form. The reply never says whether an account exists. |
| `/reset-password` (new) | New password and repeat. Public: the email's token allows the change, spent on submit, and nothing signs in. Google-only accounts are refused. |
| `supabase/templates/recovery.html`, `config.toml` | A link to `/auth/confirm?token_hash=…&type=recovery`, which passes the token on to `/reset-password`. |
| `/auth/confirm` | An expired or used link says so instead of landing on `/` silently. |

Supabase enforces the password rules; its messages are shown.

**Tests:** wrong current password; the two new ones differ; weak password;
Google-only account; e2e of the reset link made with the test setup's admin key
(`generateLink`), so no email is sent.

## Phase 4: export

No migration.

| Area | Change |
| --- | --- |
| `src/lib/export.ts` | Builds the Markdown from recordings, folders and summaries. |
| `src/app/api/export/route.ts` | `getCurrentUser()`, reads as the user and **streams** the file, recording by recording, so a large account fits the response limit. |
| Your data section | **Export** downloads it. Delete account keeps its **Coming soon**. |

Transcripts are read from `chunks` page by page (`loadChunks()`), so the file
holds what the recording page shows. Only stored summaries are included; nothing
is generated, so no usage is counted.

**Tests:** the builder (folder paths, no summary, no transcript, Japanese,
headings inside a title); the route signed out, with nothing to export, and
without another user's or trashed recordings; e2e download.

## Phase 5: delete account

One new migration: `delete_my_account()`, `SECURITY DEFINER`,
`search_path = ''`, `EXECUTE` revoked from `public` and `anon`. It deletes the
`auth.users` row of `auth.uid()` and nothing else; the cascades do the rest. It
returns the deleted recording ids. It takes no argument, so it can only delete
the caller. No `service_role` key.

| Area | Change |
| --- | --- |
| `profile.ts` | `deleteAccount({ email })`: the typed email must match the user's. |
| Your data section | The confirmation dialog, saying what goes and offering the export first. |
| After success | Clear this browser's copies of those recordings, sign out, land on `/`. |
| Privacy page | Check that what it says about deletion is true. |

Another signed-in device may keep a valid token for up to an hour. It finds
nothing and can write nothing, as every row needs the user to exist. A recording
running there can no longer be uploaded.

**Tests:** database: a user with folders, recordings (also in Trash), chats,
Planner rows and usage is removed completely and others are untouched; `anon`
can't call it. Action: signed out, wrong email. E2e with its own fixture user.

**Done when** `pnpm test:db`, full verification and the e2e spec pass, **and** it
has been seen to work on the hosted dev project (see [To verify](#to-verify)).

## Finish

With the last phase built: screenshots of settings (and the sign-in form),
`docs/agents/` (`ui.md`, `auth.md`, `database.md`, index) and
`docs/architecture.md` if account deletion or password reset counts as a new flow
there. Each phase also updates what it changes.

## Rollout

Each step needs a go-ahead.

- Phases 1, 2 and 5: back up the data, push the migration, then deploy the app.
  The e2e tests of these phases need the migration on the project they run
  against.
- Phase 3: before deploying, paste the recovery template into the hosted project
  and allow its redirect URL.
- Phase 4: only the app.

## To verify

- On hosted Supabase, a `SECURITY DEFINER` function owned by `postgres` may
  delete from `auth.users`. The local tests don't prove it.
- The hosted project can send reset emails to any address. Supabase's built-in
  sender is heavily limited; a real SMTP service may be needed.
- Whether the hosted project requires a recent sign-in to change a password.
- An export of a large account finishes within the function's time limit.

## Out of scope

Plans and payments, changing the email address, adding a password to a Google
account, a profile picture, importing, exporting chats or Planner items, more
languages, and keeping the theme in the account.
