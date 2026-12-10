# Profiles and adult PINs (the next slice of Phase 5)

Started 2026-11-22 on the owner's "move to the next phase", read as the next item in the order I gave them: kid profiles and PINs.
(Sound and the desktop layout, the rest of Phase 7, come later.) Branch `profiles`, off `main` b743968, worktree ~/broodkeep-profiles.
Status: **slice 1 is merged and live; slice 2 (PINs) has its plan in section 11 (slice 2's own version 5, 2026-12-10)** (the gates are in section 7, the slice 1 review at the end of section 10). Version 3 of the slice 1 plan (sections 1 to 10): two cheap-model reviews found 25 problems in version 1 and 15 in version 2
(section 10 says what changed each time). On 2026-11-22 the owner said "we are good then commit and push" after asking how accounts
work; read as accepting the plan and my defaults for questions 1 to 5 of section 8. Question 6 and the proposed CLAUDE.md edits were
not answered and stay open.

Two branches are not merged yet and touch the same files. `pwa-install` changes `App.tsx`, `SettingsPanel.tsx`, `app.css`, two test
files, and it makes `Game.saveNow()` return the IndexedDB write. Switching profiles needs that awaited write (it saves, then
reloads), so either that pull request merges first or slice 1 carries the same small change; the second one to merge has a small
conflict.

## 1. Scope

In (slice 1): several profiles in one account, each an adult or a kid, each with its own creature, Creature Book, coins and sleeping
hours (all already inside one save); a "who is playing" screen; each profile's save kept on the device and in the account; anyone in
Settings can add a profile (adult or kid, chosen when it is made, with no effect yet) and rename one. Limiting that to grown-ups comes
with the lock in slice 2.

In (slice 2): an optional 4 digit PIN on adult profiles, and the lock that goes with it.

Not in, each its own later slice: removing a profile, changing a profile between adult and kid, soften mode, play limits and quiet
hours, the family wide Creature Book, the history table, password reset, a separate sign in per kid. The family signs in once, as
the account, and picks who is playing. Removal is left out on purpose: it deletes a child's saves and backups for good, and it needs
its own answers (confirmation, what a device that still has the game does). A profile made by mistake can be renamed and used.

## 2. What is there now (checked in the code on `main`)

- The server keeps one save per profile (`saves.profile_id`), but every route uses the account's first profile, the lowest id
  (`db.firstProfileId`, `ORDER BY id LIMIT 1`, called in `functions/api/save.ts`). Registering makes one profile called "Player"
  (`db.createAccount`). The `profiles` table has `id`, `account_id`, `name`, `created_at`.
- The device keeps one game under the IndexedDB key `save` and one record of the account under `cloud` (`src/sync/local.ts`; the record
  is `CloudMeta` in `src/sync/sync.ts`: username, signed in, revision, savedAt, dirty). `writeSave` always writes the key `save`,
  `readFailed` in `local.ts` is one flag for the whole module, and `src/sync/cloud.ts` hard codes `/api/save`. `src/main.tsx` builds
  one `Game` and one `CloudSync`. A `CloudSync` has its own 30 second timer and writes its own record.
- Signing out sets `signedIn: false` on the one `CloudSync`'s record (`sync.ts` `signOut`, and `failed` for an ended session).
- Settings opens for anyone, and tapping the version line 7 times opens the developer panel with no check (`SettingsPanel.tsx`).
  CLAUDE.md section 8 puts that panel behind an adult profile's PIN.

## 3. Decisions (mine unless it says owner)

1. **(owner) Profiles belong to the account, so more than one needs a sign in.** Signed out works as today: one game on the device
   (the first profile's), no picker. A family that wants kid profiles signs in once on each device.
2. **The first profile is the old "Player".** It is the lowest id on the account, an adult, and it can be renamed. It keeps the device
   keys `save` and `cloud` it has now, so nothing is moved and no old page or tab is cut off. Any other profile uses `save:<id>` and
   `cloud:<id>`. Signed out play is the first profile's game; the other profiles' games stay on the device, out of sight until the
   next sign in, so signing out never loses a game.
3. **A profile's kind (adult or kid) is chosen when it is made and does not change in this slice.** The first profile is an adult, so an
   account always has at least one.
4. **(owner) What the PIN lock does (slice 2).** An adult profile may have a 4 digit PIN; a kid never does. No PIN, no lock.
   - An adult profile that has a PIN asks for it every time that profile is opened: chosen from the picker, and also after a reload
     (the choice survives a reload, so a child cannot skip the keypad by reloading an adult's open game).
   - Settings: free in an adult profile (it was chosen already). In a kid profile Settings ask for any adult's PIN, but only if some
     adult has one.
   - Developer panel (tap the version line 7 times): only from an adult profile, and it asks that profile's own PIN if it has one. In a
     kid profile the 7 taps do nothing. This is CLAUDE.md section 8 word for word ("from an adult profile ... then enter that
     profile's PIN"); version 1 of this plan changed it by mistake.
   - Setting a first PIN is free, typed twice to catch a slip. Changing or clearing a PIN asks for the current one (the keypad
     checks it; the server does not).
   - **The lock has holes by design:** an adult profile with no PIN opens for anyone, kids included, from the picker. The lock only
     works when every adult profile has a PIN. Settings shows a warning line while a kid profile exists and an adult has no PIN. And
     a kid in an adult profile that has no PIN can set a first PIN on it and lock the grown-up out.
   - A forgotten or hijacked PIN is cleared by the owner in the D1 Console (section 9 has the statement).
5. **The PIN is a lock on the screen, not a security boundary,** and the docs say so. Anyone signed in as the account can change
   profiles through the API, and every signed in device holds the PIN hashes, so anyone with a device's storage can try all 10,000
   PINs offline; the wrong try wait below is client state and does not stop that. The PIN is stretched in the browser (PBKDF2-SHA256,
   random 16 byte salt, 200,000 rounds, a choice: fast enough for a keypad, the password uses 600,000), and the server keeps the
   resulting text and never checks a PIN (a server check needs more CPU than a free plan request has, and the lock must work offline).
   That differs from CLAUDE.md section 3 ("Adult PINs are handled the same way" as passwords, with a second salted hash on the
   server); see section 8 for the proposed wording.
   - Format: `pbkdf2$<rounds>$<salt>$<hash>`, salt 22 characters and hash 43 characters of base64url, rounds 100000 to 1000000. The
     server refuses anything else and the device refuses it when parsing, so a bad row cannot make a keypad hang.
   - Wrong tries: counted on the device in one record `pin-tries` (count and wait-until), not per profile. 5 wrong in a row make the
     keypad wait a minute, flat, with no escalation. The record survives a reload. A wait-until more than a minute ahead is treated
     as a minute (a clock set back must not lock the keypad for days). A try during the wait is refused even if right. The
     arithmetic, so nobody is surprised: 10,000 PINs at 5 tries a minute is about 33 hours to try them all, about 17 on average.
   - Changing a PIN has no compare-and-set: the last device to write wins, so a stale device can overwrite a newer PIN. Accepted
     for a household with two grown-ups.
   - The list of PIN hashes is read from the stored list, which refreshes at start, when the page comes back to the front, and when
     the picker or Settings opens. So a PIN changed on another device is used after the next of those.
6. **Names.** Trim spaces, make a run of spaces inside one space (so "Mia  B" and "Mia B" cannot both exist and look the same), and normalise to NFC; 1 to 20 code points (an emoji counts as one); only letters, marks, digits, space,
   apostrophe, hyphen and period (so no control or invisible characters, and no emoji in this slice); unique within the account
   compared as `name.toLowerCase()` after normalising. The server stores that comparison text in `name_key` (SQLite's own NOCASE only
   folds ASCII, so it cannot be the rule) and the device runs the same function to refuse early. At most 8 profiles per account.
7. **The picker** ("Who is playing?") shows at the start of a session when the account has 2 or more profiles, one big tile each
   with the creature's picture (from the game on this device; an egg if it was never opened here) and the name. It does not skip
   itself, so a shared tablet always asks. The tiles stay in the account's order (first profile first), so a tile never moves under a
   child's finger: "the last profile used is listed first" was in version 3 and was left out of slice 1. The choice is kept in
   `sessionStorage` (it survives a reload, is gone when the app is closed), read only when the device is signed in, and cleared on
   sign out and when a session ends. If `sessionStorage` cannot be written (a blocked or private window) the picker and the header
   button are not offered and the first profile plays; Settings says so (a note under the list of players). A header button opens the picker again. With one profile
   there is no picker and no button. One gap, on purpose: a signed in device that has no stored list for this account yet (the first
   start after the update, or right after signing in) opens the first profile as today, fetches the list, and shows the header button
   when it lands; the picker shows from the next start. Waiting for the list would need a timeout and a late picker.
8. **Switching = save, send, reload.** The open game is saved (awaited), `cloud.flush()` is started, the choice is stored and the
   page reloads. No second `Game` or `CloudSync` ever lives in one page, so there are no stale timers and no listener to swap. The
   send is best effort, not a guarantee: `flush` queues behind a send already running, the browser lets a request outlive the page
   only when the body is under 60,000 characters (`cloud.ts`), and a profile at revision 0 sends nothing on `flush`. Nothing is lost
   when it does not go: the profile stays marked as changed, and its `CloudSync` sends it the next time that profile is opened.
9. **Old pages keep working during the switch.** `GET` and `PUT /api/save` without a `profile` use the first profile, as now.
10. **Order of the owner's steps:** run migration 0003 in the D1 Console first (old code ignores the new columns), then merge right
    away. An account made in the gap gets a profile with an empty `name_key` (the old `createAccount`); the first `POST /api/profiles`
    on that account fills it in (section 4).
11. **One place says who is signed in: the device's `cloud` record (the first profile's).** A profile's own `cloud:<id>` record only
    contributes its `revision`, `savedAt` and `dirty`. When the shell builds a profile other than the first, it takes `username` and
    `signedIn` from `cloud` (so a stale `signedIn: false` in `cloud:<id>` cannot leave that profile unsynced), and when
    `cloud:<id>` does not exist yet (a profile opened for the first time on this device) it starts from `{ revision: 0, savedAt: 0,
    dirty: false }`. Without that, `CloudSync` gets no record at all and ignores every change. Sign in and sign out are offered only in
    the first profile (the other profiles show "Signed in as ..."). If a session ends while another profile is open, the shell writes
    `cloud` as signed out (read the record, change `signedIn`, write it back) and reloads into single player.

## 4. Server

Migration `0003_profiles.sql` (one Console paste, run once, section 9):
- `profiles.kind` text not null default `'adult'`, checked to `'adult'` or `'kid'` (every existing row becomes an adult).
- `profiles.name_key` text not null default `''`, then `UPDATE profiles SET name_key = lower(name)` for the existing rows (every
  account has exactly one profile, "Player", so no clash), then a unique index on `(account_id, name_key)`.
- `profiles.pin_hash` text, null when there is no PIN, checked `pin_hash IS NULL OR kind = 'adult'`. Present from slice 1 so the owner
  runs one migration; slice 1 never reads or writes it.
- `db.createAccount` also sets `name_key` for the new "Player" profile (`'player'`).
Checked 2026-11-22 with a scratch script on SQLite 3.51.2 (`node:sqlite`), 0001 and 0002 applied first and two accounts made: all
three `ADD COLUMN` statements, the `UPDATE` and the index are accepted; both existing "Player" rows read as adults with
`name_key = 'player'`; a kid with a PIN, a kind that is neither, and the same name key in one account are refused; the same name key
in two accounts is accepted; turning a profile with a PIN into a kid is refused. Whether D1's SQLite behaves the same is checked on the
live database in the owner's step (section 9).

Routes (a session is needed; writes are same site JSON requests with the small body cap, like the existing ones). A profile id that
is not the session account's answers 404, the same as one that does not exist.
- `GET /api/profiles` returns `{ profiles: [{ id, name, kind }] }` (slice 2 adds `pinHash`), the first profile first.
- `POST /api/profiles { name, kind }`: `kind` is required. First `UPDATE profiles SET name_key = lower(name) WHERE account_id = ?
  AND name_key = ''` (fills in a profile made in the migration gap), then one conditional statement `INSERT INTO profiles (...)
  SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM profiles WHERE account_id = ?) < 8`, in one `DB.batch`. One statement is atomic, so
  two devices cannot both make the 8th and 9th. `changes` of 0 means the limit (409 with its own message); a thrown unique error
  (`isUniqueViolation`, as `db.ts` does for usernames) means the name is taken (409); a missing `meta.changes` is a 500, never read
  as "limit". The answer is `201 { id, name, kind }`: the id comes from a `SELECT` on `(account_id, name_key)` after the insert,
  because the D1 types and the test stand-in (`functions/_lib/types.ts`, `tests/cloud-helpers.ts`) return only `changes`. The new
  profile starts with no save.
- `PATCH /api/profiles { id, name }` renames: `id` must match `^[1-9][0-9]{0,9}$`; `UPDATE ... WHERE id = ? AND account_id = ?` with 0
  rows changed answers 404 (not the account's, or missing); a name clash answers 409 (the unique error must be mapped here too, or
  `response.ts` turns it into a 500). Slice 2 also takes `{ id, pinHash }`, `null` clearing it. Unknown fields, an empty body, or a
  body that is not an object answer 400. The route's allowed methods (`wrongMethod`) are GET, POST and PATCH.
- `GET` and `PUT /api/save?profile=<id>`: `profile` must match `^[1-9][0-9]{0,9}$` and appear once, otherwise 400; without it, the
  first profile. The profile id goes through the id lookup (404 if not the account's). The ids go in the query (`/api/save`) or the body
  (`POST` and `PATCH /api/profiles`), never the path, so no dynamic route and no change to `Context` or the test helper's call.

## 5. Device

- `src/sync/local.ts`: `loadSave(key)`, `writeSave(save, key)`, `loadCloudMeta(key)`, `writeCloudMeta(meta, key)`, all defaulting to
  `save` and `cloud`. `readFailed` becomes a set of keys; an unreadable save is kept as `<key>-unreadable`. New keys: `profiles`
  (`{ username, list }`, so a list from another account is ignored) and `pin-tries`.
- `src/sync/cloud.ts`: `fetchSave(profile?)`, `sendSave(put, profile?)`, `fetchProfiles`, `addProfile`, `renameProfile`. The `Api`
  object handed to a `CloudSync` is bound to its profile's id; `CloudSync` itself does not change.
- `src/ui/game.ts`: `Game` takes the key it writes to (default `save`). The tests that mock `writeSave` change with it.
- `src/sync/profiles.ts`: the profile types, the shape check for what the server sends, the name rule, and in slice 2 the PIN
  functions (make a hash, check a PIN, the wrong try record).
- `src/main.tsx`: reads the device's account record (`cloud`) and decides in this order: not signed in, the first profile; signed in
  with a stored list for this username, the profile in `sessionStorage` if it is on the list, else the picker when there are 2 or
  more, else the first; signed in with no stored list, the first profile (decision 7). It builds the one `Game` and `CloudSync` with
  that profile's keys and the record rules of decision 11, wraps every `sessionStorage` call in try/catch, and refreshes the list in
  the background (triggers: start, the page coming back to the front, the picker or Settings opening, and a sign in). If a profile
  other than the first sees the session end, it does what decision 11 says.
- `src/ui/Picker.tsx`, and in `src/ui/PlayersSection.tsx` the "Players" part of Settings (list, add, rename) and the header button, and in
  `AccountSection.tsx` the account part of Settings: the
  sign in form, "Sign out" and the sign up form show only in the first profile; other profiles show "Signed in as ...".
- Slice 2: the PIN keypad component and the Settings and developer panel checks.

## 6. Edge cases to test (written before the code, as the working rules ask)

Profiles and saves (server)
- A profile id from another account on every route, `?profile=` and PATCH (404, and nothing written or read).
- `profile` values: missing (first profile), empty, `abc`, `1.0`, `-1`, `0`, `01`, 11 digits, repeated twice, `1e3`.
- Names: empty, spaces only, 21 code points, exactly 20, 19, a name that differs only by case, `Ślimak` against `ślimak`, a zero
  width space, a right to left override, a control character, an emoji (refused in this slice), an apostrophe and a hyphen
  (accepted), leading and trailing spaces (trimmed, then compared), the same name in two different accounts (accepted).
- The 8th profile (accepted), the 9th (refused), two creates racing at 7 (exactly one wins), two creates with the same name
  racing (one 409).
- `kind` missing, `kid`, `adult`, anything else. Unknown fields, a body that is not an object, a body over the cap.
- `POST` answers `201` with the new `id`; `PATCH` renaming to a name another profile of the account has (409, not 500), renaming to
  its own name in another case (accepted), a profile id of another account (404), `id` as a string, `0`, negative, 11 digits, missing.
- A profile made while the old `createAccount` ran (empty `name_key`): the next `POST` fills it in, and `Player` is then refused as
  a second "Player".
- `changes` missing from the database answer on the conditional insert: 500, not "limit".
- `GET` with the wrong method on `/api/profiles` answers 405 with `Allow: GET, POST, PATCH`.
- `PUT /api/save` for profile A never changes profile B. Two profiles of one account sync independently, each with its own revision.
- An account made under migrations 0001 and 0002 and then migrated with 0003: its one profile reads as an adult with name_key set
  (the test helper learns to stop at a migration number). `createAccount` after 0003 sets `name_key`.
- Old client: `GET`/`PUT /api/save` without `profile` still hit the first profile once other profiles exist.

Device (state kept in step between devices, so the passive device comes first)
- A tablet left open and idle on kid A while the phone plays kid A: the idle one must not overwrite (same rule as today, per profile).
- A tablet open on kid A while the phone renames kid A: the new name appears after the next list refresh; the game is untouched.
- A profile made on the phone appears on the tablet at the next list refresh (start, page back to the front, picker or Settings open).
- A profile that is dirty on this device but not open (a failed send before switching): it sends when it is next opened. State
  that this is the accepted behavior and test that nothing is lost in between.
- Switching with a send on its way, with a write to IndexedDB on its way, and twice in a row. After the reload the old profile's
  game and record are exactly as saved.
- A profile opened for the first time on a device when the account already has its game: the account's game is taken without asking
  (an untouched egg adopts it, as a new install does).
- The first profile: its keys stay `save` and `cloud` (no key moves), a game saved before the update is still there after it.
- Signed out: single player on `save`, no picker, no header button, and the first profile's game is the one shown even though the
  device had been playing another profile.
- Sign out in the first profile: signed out on this device (the logout route ends this browser's session only), single player, the
  `sessionStorage` choice cleared. The other profiles' local games stay under `save:<id>`.
- A profile with no `cloud:<id>` record (made on the phone, opened for the first time here; or the phone's own first open): it starts
  from revision 0 and takes `username` and `signedIn` from `cloud`, then pulls and pushes like any profile (a change by the player
  marks it dirty and arms the timer; the account's game is adopted when this device's is an untouched egg).
- A stale `signedIn: false` in `cloud:<id>` after the session ended there, then the first profile signs in again: opening that
  profile syncs (the shell takes `signedIn` from `cloud`).
- Sign in or sign out offered in another profile: not offered (the form and the button are absent).
- `sessionStorage` throws or is full: the page still loads, the first profile plays, the picker and button are not offered.
- A signed out start with a leftover `sessionStorage` choice: ignored (not signed in comes first), single player.
- A signed in device with no stored list: the first profile opens, the list is fetched, the header button appears when it lands, the
  picker shows at the next start. A stored list tagged with another username counts as no list.
- Sign in during a session in the first profile triggers a list refresh.
- A first-profile window left open from before a session ended in another profile: its next player action writes `cloud` from its own
  copy (`signedIn: true`) and it learns the session ended at its next server call. Known and accepted (the same two-window behavior
  as today); the shell's own write of `cloud` reads the current record first, so it never drops other fields.
- Switching when the open profile is at revision 0, or when its save is over 60,000 characters (no keepalive): nothing is lost, the
  profile stays dirty and sends when it is next opened.
- **Existing behavior on `main` that this plan leans on, not fixed here:** a change made while signed out is never marked dirty
  (`CloudSync.noteSave` ignores it), so signing in again as the same account while another device has saved since makes the
  account's newer game replace the signed out play, with no backup (by reading `sync.ts`, not reproduced). Signed out play is the
  first profile's game, so profiles make this slightly easier to meet. A section 8 question asks whether to fix it separately.
- Sign in as the same account again: the picker and the other profiles' games are back. Sign in as a different account: the stored
  list (tagged with the old username) is ignored, the new account's list is fetched, and the first profile follows today's "which game
  to keep" question.
- A session that ends while a profile other than the first is open: the shell signs the device out and reloads into single player.
- The device starts offline: the picker is built from the stored list; an offline start with no stored list is single player.
- The list fetch answers 500 or malformed (migration 0003 not run, or a bad row): the stored list stays, nothing breaks, Settings
  says the players could not be loaded.
- The stored list names a profile id the server does not know (404 on its sync): the game stays on this device and the error shows;
  nothing is deleted. (Removal is not in this slice, so this only happens after manual database work.)
- Two devices create the same name at once: the second gets the clear 409 message and no profile.
- One unreadable `save:<id>`: that profile starts as an egg and keeps the unreadable copy; the other profiles still write.
- A layout check by script, not by eye: every name up to 20 wide characters (`WWWWWWWWWWWWWWWWWWWW`) measured against its picker
  tile and the Settings list row at 320, 360 and 390 px, `scrollWidth <= innerWidth` on the picker, the header with the new button
  and Settings at each width, and one contact sheet of the variants looked at before the tests are written.

The PIN lock (slice 2; a gate: whatever passes it lets an action go ahead, so each case is a test)
- PIN text: exactly 4 digits accepted; 3 and 5 digits, empty, spaces, letters, `0000`, `0042` (leading zeros survive), a pasted value
  with spaces (refused), never turned into a number.
- A wrong PIN 4 times then the right one (works, count cleared); 5 wrong in a row (waits); the 6th try while waiting is refused even
  if right; right after the wait; a reload during the wait (still waiting); the clock set back (the wait is at most a minute); the
  same record serves every profile.
- An adult profile with a PIN asks again after a reload (the `sessionStorage` choice does not skip the keypad); an adult without
  a PIN does not ask. Setting a first PIN needs it typed twice (a mismatch sets nothing).
- Each rule of decision 4, both ways: an adult with a PIN is asked when opened; an adult without one is not; a kid profile's Settings
  ask when any adult has a PIN and not when none has; either of two adults' PINs opens Settings in a kid profile; Settings in an adult
  profile are free; the developer panel in an adult profile asks that profile's PIN (and not when it has none); 7 taps in a kid profile
  do nothing; a kid profile cannot be given a PIN (server refuses, database check refuses); changing or clearing a PIN asks for the
  current one; setting the first PIN is free.
- The warning line shows exactly when a kid profile exists and an adult has no PIN.
- `pinHash` shapes: valid, wrong prefix, rounds 99999 and 1000001, salt or hash too short or too long, characters outside base64url,
  an empty string, a very long string, `null` (clears it). A hash made with another rounds value still checks.
- The PIN and its hash never appear in a log line or an error message.
- A PIN cleared or changed on a second device: the first device uses the new state after its next list refresh; a keypad that is open
  while the list refreshes checks against the new hash.

## 7. Slices and gates

- **Slice 1: profiles without PINs.** Migration, routes, device keys, the shell, the picker, the header button, the "Players" part
  of Settings (list, add, rename), tests for the section 6 groups above, the layout script and contact sheet, a mutation run on every
  new guard, a cheap-model review before any test runs, and an end to end run with `wrangler pages dev` and a local D1 (two profiles,
  switching, a second window, the first profile's game surviving the update). Everyone is allowed in Settings, as today.
- **Slice 2: PINs and the lock.** Migration is already done. `pinHash` on the routes, the keypad, the hashes, the checks, the wrong
  try record, the section 6 PIN cases.
- Later, own slices: removing a profile, changing a profile's kind, soften mode (needs the soft looks decided), play limits and quiet
  hours, the family Creature Book, history.

## 8. To decide before slice 1 (owner)

1. Profiles need a sign in, and a signed out device stays single player (the first profile's game). OK?
2. The PIN lock as written in decision 4: an adult profile with a PIN asks on every open, including after a reload; Settings and the
   developer panel as listed; and the holes (an adult with no PIN opens for anyone, and a kid there can set a PIN and lock the grown-up
   out until you clear it in the Console). OK, or should Settings also be locked inside an adult profile?
3. A header button for "switch player". OK, or only through Settings?
4. Slice 1 first (no PINs), then slice 2 as a separate pull request. OK?
5. Removing a profile and changing adult or kid are left for later slices. OK?
6. Separate from profiles: play done while signed out can be overwritten when you sign in again and another device has saved since
   (section 6, "existing behavior"). The fix is small (mark signed out changes as changed, so the existing "which game to keep" rules
   decide). Fix it in its own pull request, or leave it?

Two edits to this project's CLAUDE.md for the owner to approve (not applied):
- Section 3, the sentence "Adult PINs are handled the same way." becomes: "Adult PINs are a screen lock: stretched in the browser, stored
  as text on the profile, and never checked by the server."
- Section 5, `profiles (account, name, adult or kid, optional PIN hash, soften mode, settings)`: settings stay inside the save for now
  (sleeping hours), and soften mode comes with its own slice.

## 9. What the owner does in Cloudflare (written out with the build, in the style of docs/cloud-saves.md section 6)

Numbered steps, about 5 minutes, before merging slice 1:

1. Cloudflare dashboard, Storage and Databases, D1, `broodkeep`, Console tab.
2. Paste the SQL text of `migrations/0003_profiles.sql` (open the file and copy its text: the first lines are `--` comments, then
   three `ALTER TABLE profiles ADD COLUMN ...` lines, an `UPDATE`, and a `CREATE UNIQUE INDEX`; pasting the file name does not work) and run it once.
   Old code ignores the new columns, so running it before the merge is safe.
3. Check it: run `SELECT id, name, kind, name_key, pin_hash FROM profiles;`. Every row should show `adult`, the name in lower case under
   `name_key`, and an empty `pin_hash`.
4. Merge the pull request, wait for the deploy, then open the live site: the sign in goes to the "who is playing" screen only when the
   account has more than one profile; add a second profile in Settings, Players, and switch to it.
5. If the console shows `duplicate column name` the migration already ran: do not run it again, go to step 3. If it stops partway with any other error,
   stop and tell me the exact text; do not run the pieces by hand. Never run `wrangler d1 migrations apply --remote` afterwards: Wrangler's
   tracking does not know about a Console paste.

To clear a forgotten PIN (from slice 2 on; nothing writes `pin_hash` yet): Console, `SELECT id, name, kind FROM profiles;` to find the id,
then `UPDATE profiles SET pin_hash = NULL WHERE id = <id>;`.

## 10. Review log (2026-11-22)

A cheap-model reviewer read version 1 against the code and CLAUDE.md and returned 25 findings (its section 2 check found no wrong
statement of fact). I checked the central ones in the code before acting (`writeSave` writes only `save`; `cloud.ts` hard codes
`/api/save`; the first profile is the lowest id; `CloudSync` keeps its own timer; sign out changes one record). What changed:
- No key move (findings 1, 7, 9, 10): the first profile keeps `save` and `cloud`; other profiles add keys; lists are tagged with the
  username.
- Switch by reload (6, 8): no second `Game` or `CloudSync` in a page; `Game` and `local.ts` take a key; `cloud.ts` takes a profile.
- First profile protected, removal and kind change deferred (2, 11, 12 partly): fewer races; the 8 profile limit and the name
  clash use one conditional write each (12), with a 409 mapping.
- Lock rules rewritten (3, 4, 15, 16, 24): the hole is stated, the developer panel follows CLAUDE.md section 8, changing a PIN asks
  for the current one, the wrong try record has a place and rules, the picker never skips itself.
- PIN storage stated honestly with a fixed format (13, 14); two CLAUDE.md edits proposed (13, 25).
- Names (17), route details (18), the pre-0003 test (19), the missing device cases (20), the layout script (22), the owner steps (23).
- Size (21): drop the move, switch by reload, defer removal, ship slice 1 without PINs. Kept as the owner decided: a PIN per adult
  profile, and the header button stays a question (3 above).

Second review, of version 2 (15 findings, same day). I checked these in the code before acting: a profile with no `cloud:<id>`
record gets a null record, so `CloudSync` ignores every change (`sync.ts` `noteSave`, `current()`); `keepalive` needs a body under
60,000 characters (`cloud.ts`); a change made while signed out is never marked dirty; the sign in form shows in whichever profile is
open (`AccountSection.tsx`). What changed in version 3:
- Sign in state has one authority and a missing record has a rule (decision 11, section 5); sign in and sign out only in the first
  profile (findings 1, 4, 12).
- The start rule is in a fixed order, with a rule for a missing list and for `sessionStorage` failing (3, 6).
- Wording that contradicted itself fixed: who may add and rename in slice 1, "never hides a game", "signed out everywhere" (7).
- An adult profile with a PIN asks on every open, so a reload cannot skip it; the first PIN is typed twice; the kid-locks-the-adult
  hole is stated; the guess arithmetic and last write wins are stated (8, 9, 13, 14).
- The real guarantee of a switch is written down (10).
- Server contracts written: the answer and id of `POST`, the 404 and 409 of `PATCH`, the allowed methods, the one statement for the
  limit, the backfill for the migration gap (5, 15). Not verified against D1: how it reports `changes` for `INSERT ... SELECT`, and
  its error text for the composite unique index; the owner's live check covers them.
- Finding 2 (signed out play can be overwritten) is existing behavior on `main`, not part of this slice: noted, and a question for
  the owner (section 8, question 6).
- Finding 11 (size): kept the kind choice at creation (it cannot change later in this slice and slice 2 needs it); the header button
  stays an owner question; nothing else cut.

Slice 1 review (2026-11-22, a cheap-model reviewer on the built diff, 14 findings; it ran nothing). I checked each against the code and the
browser run before acting. Fixed, each with a test that failed before the fix:
- `loadSave` marked a key as unreadable on one failed read and never cleared it, so a failed read for a picker picture could stop that
  profile's game from saving for the rest of the page (`tests/local-storage.test.ts`, with a small IndexedDB stand-in).
- `Roster.account` kept the previous account's list and open profile when another account signed in on the same page; `add` and `rename`
  with no list would have stored a one item list as the whole list. Both fixed, with tests.
- The picker could start two games on one key from a double tap (guard in `main.tsx`; the browser run counts the seed draws of a single
  and a double tap and needs them equal).
- Settings did not say why there was no chip and no picker when `sessionStorage` is blocked, and a list fetch that answered with an
  error was silent when a list was stored. Both fixed as the plan says.
- The two "exactly one wins" tests could not fail on a count-then-insert regression: the D1 stand-in finishes one request before the next
  starts. `slowReads` (tests/cloud-helpers.ts) makes each read answer late; the mutant now fails on its own assertion. PATCH now has the
  same bad-name table as POST, and a test title that claimed more than it checked was split.
Changed in the plan, not the code: the picker order, the space rule and the shape of `GET /api/profiles` above (the code was right and
the plan said otherwise or less). Not fixed, written in known-issues.md: reloads do not wait for the "changed" mark's write, and the
shell (`main.tsx`) has no unit test; the browser run covers it.

Second review, of the fixes (8 findings, all checked). Fixed with tests that failed first: the answer to an add or a rename was applied to
whatever list was current when it arrived (another account's list, a list that already had the new player, no list); the number rule
let in superscripts, fractions and numerals (`\p{N}`) where the plan says digits (now `\p{Nd}`); a test title said a list is hidden on
sign out but did not check it. Fixed in the docs: three lines of sections 4 and 5 named the wrong file, function or place for an id. Moved:
the same-name race test now sits with the names. Not done: a width check for the rename label in the repo (the browser run measures it,
and its script is not in the repo). Equivalent mutant noted: the "no list" half of the stale-answer guard cannot be told apart from the
"someone else signed in" half, because changing account always drops the list.

## 11. Slice 2: PINs and the lock (slice 2 plan version 5, 2026-12-10)

Started 2026-12-10 on the owner's "yes to all three edits, then start PINs", the next item of the order I gave (Kid-compare Book page, PINs, soften mode), under the standing orders of 2026-11-25 and 2026-11-28. Branch `profiles-slice-2` in ~/broodkeep-a3, off `origin/main` 7d041a6. Decisions 4 and 5 of section 3 and the owner's answers to section 8 questions 1 to 5 stand (closed 2026-11-22, progress.md); the two CLAUDE.md edits are applied (CLAUDE.md:58 and :129). This section adds what slice 2 needs; where it says "(mine)" the owner may overrule it. The slice 2 versions are numbered apart from the "version 3" of sections 1 to 10. Version 5 answers the 16 findings of the fourth cheap-model review (11.6, after 18, 19 and 18 in the first three). It also takes that review's scope note S-b: **the recheck of a wrong entry against a fresh list, which versions 3 and 4 had and which was beyond decision 5, is dropped**; it was behind eight findings over three reviews. What stays is what section 6 already says: a keypad that is open while the list refreshes checks against the new hash.

### 11.1 What is there now (read in the code on `main` 7d041a6, 2026-12-10)

- The migration already ran in the owner's Console (their word, not checked by me): `profiles.pin_hash TEXT CHECK (pin_hash IS NULL OR kind = 'adult')` (`migrations/0003_profiles.sql:7`). Nothing reads or writes it: `listProfiles` and `findProfile` select `id, name, kind` (`functions/_lib/db.ts:57-58` and `:61-65`), the handlers return those rows as they are (`functions/api/profiles.ts:13` and `:28`; the rename answers through `findProfile`, `db.ts:114`), a save request for a profile other than the first goes through `findProfile` too (`profileForSave`, `db.ts:68-70`), and `PATCH /api/profiles` takes only `{ id, name }` (`functions/_lib/validation.ts:126-130`, `functions/api/profiles.ts:24-30`).
- `Profile` is `{ id, name, kind }` (`src/sync/profiles.ts:7-11`), parsed by `parseProfile` and stored in the device's roster record; the account list is read by `Roster` (`src/sync/roster.ts:73`) and the start rule is `decideStart` (`roster.ts:45-52`). **The api functions return the server's JSON as it came, not what the parser read**: `isProfileList` only checks (`src/sync/cloud.ts:98`), `fetchProfiles` returns `reply.value.profiles` and `addProfile` and `renameProfile` hand back `reply.value` (`cloud.ts:100-107`); `Roster.take` stores a list as given (`roster.ts:197-201`), while a list read back from the device goes through `parseStoredRoster` (`roster.ts:24-29`).
- **A device record that cannot be read reads as nothing**: `loadCloudMeta` and `loadRoster` return null on any error (`src/sync/local.ts:83-89`, `:100-106`), and `decideStart` then opens the first profile with no list (`roster.ts:45-46`). With a choice that cannot be kept (`canRemember` false) it never shows a picker: it opens the first profile (`roster.ts:49`; `Roster.switchBlocked`, `:116-118`).
- `main.tsx` decides the profile (`:22-29`), shows the picker (`:31-42`, with an `opening` guard that stays set after a tap) and calls `open` (the definition is `:47`; the calls are `:38` from a tap and `:43` from the start), which awaits the saved game (`:50`), builds the `Game` and the `CloudSync` (`start()` runs a sync when the profile is signed in, `src/sync/sync.ts:119-121`), and only then builds the `Roster` (`:64`) and refreshes the list (`:72`); its `visibilitychange` listener, which refreshes the list on coming back to the front, is inside `open` (`:85-91`).
- Settings opens from two places (`src/ui/App.tsx:119` and `:129`) and **refreshes the account's list when it opens** (`src/ui/PlayersSection.tsx:138`); that effect runs once Settings has mounted, so after any gate in front of it. The developer panel opens on the seventh tap of the version line with no check at all: `tapVersion` calls `onDev()` for any profile (`src/ui/SettingsPanel.tsx:41-47`) and `App.tsx:151-152` opens the panel; its header comment still says a PIN is planned. **Adult Mode is a display checkbox in Settings, saved per profile** (`SettingsPanel.tsx:85-97`, `settings.adultMode`); it is not the profile's kind.
- The only sign in form is in Settings (`AccountSection` is used only by `SettingsPanel.tsx:123`, and shows the form when signed out). A session lasts 90 days (`functions/_lib/auth.ts:8`).
- A new version waits for "Update now" in Settings (`App.tsx:59-60`), so a device can run the old build for a long time.
- Any player in Settings can add and rename players (`PlayersSection.tsx`, "Anyone in Settings can use it in this slice").
- `local.ts` keeps `get` and `put` private (`:33`, `:42`) and exports one function pair per record (`loadRoster` and `writeRoster`, `:100-108`).
- `grep` of `src/main.tsx`, `src/sync` and `src/ui` for `addEventListener` finds `visibilitychange` (`main.tsx:85`, `App.tsx:101`, `TrainGame.tsx`), `pagehide`, and `keydown`, and no `online` listener; `src/sync` has no timeout or `AbortSignal` (grepped for `AbortSignal`, `timeout`, `AbortController` and `signal`).
- `tests/cloud-rules.test.ts` already has three guards on `deriveKey`: `:70` pins `KDF_ITERATIONS` to 600,000, `:114-122` compares it with Node's `pbkdf2Sync` at a small round count, and `:141-143` ("uses 600,000 rounds unless told otherwise") compares it with no round count against `pbkdf2Sync` at 600,000.
- The art set has a `lock` picture (`src/art/sprites.ts:62`, used in `HabitatBar.tsx:113`); it has no hourglass.
- The test setup is vitest with no DOM library (`package.json`): screens are checked by Playwright scripts in `tools/verify/` (several use `page.clock`, for example `bond-browser.mjs:255-270`). The slice 1 browser script was scratch and is gone (progress.md says so), so this slice's scripts are kept in `tools/verify/`.
- **A local D1 runs here** (looked at 2026-12-10; the migration and the 401 are in the saved outputs `wr-migrate.txt` and `wr-dev.txt` of the session scratchpad, scratch-only; the start time was not saved): `wrangler d1 migrations apply broodkeep --local --persist-to <dir>` applied 0001 to 0003, and `wrangler pages dev dist --port <p> --persist-to <dir> --binding SIGNUP_CODE=<code>` answered `/api/profiles` with 401 without a session. Killing the `npx` wrapper left 4 child processes on the port (seen in a terminal, not saved: found with `pgrep` and stopped by PID), so the run script starts wrangler in its own process group and kills the group in its `trap`.
- The main chunk is 647.35 kB against `chunkSizeWarningLimit` 650 (`vite.config.ts:34-37`, whose comment says the game is one bundle on purpose and to look at splitting before it nears the limit; the limit went 500, 600, 650 as slices grew). Server errors log only a name and message, never the request (`functions/_lib/response.ts:34-44`). Node's `pbkdf2Sync` at 200,000 rounds took 26.3 to 26.6 ms for one hash on this machine (a desktop, Node v22.22.1; three runs saved in `pbkdf2-time.txt`, scratch-only; a browser's WebCrypto and a phone are not measured).

### 11.2 Decisions for slice 2 (mine unless it says owner)

1. **Wire shape.** `Profile` gets an optional `pinHash`, present only on an adult that has a PIN. `GET /api/profiles` and a `PATCH` answer carry it when set; `POST` never does. The shared `parseProfile` reads a missing or `null` one as "no PIN", reads a string only when it matches the hash format (decision 3), and **reads any other `pinHash` (a string in another shape, or a hash on a kid) as "no PIN" for that profile without refusing the list**, so one bad row cannot stop the whole list from refreshing. **That rule must hold on every path a list takes, so the api functions return what the parser read, not the raw JSON** (`fetchProfiles` returns `parseProfileList`'s list, `addProfile`, `renameProfile` and the new `setPin` return `parseProfile`'s profile; the check function keeps its job and the value comes from the parser): a refresh that meets a bad hash stores that profile with no `pinHash`, the same as the next start reads it from the device. That fails open for that one profile: a hash edited by hand in the Console into a bad shape unlocks that adult on every device that refreshes (accepted: the only hand edit the docs ask for is setting `NULL`, and the server only writes hashes of the right shape). Profiles with no PIN keep the exact shape they have now, so the existing exact-shape tests (`tests/cloud-profiles.test.ts:114`, `:126`, `:282`; `tests/profiles-device.test.ts`, 54 `it(` calls) stay as they are.
2. **Server.** `listProfiles` and `findProfile` select `pin_hash` as well, and **one mapper in `db.ts` turns a row into the wire profile: `pin_hash` becomes `pinHash` and a NULL becomes a missing key** (the handlers return rows as they are today, so without it a profile with no PIN would answer `pin_hash: null` and break the exact-shape tests); the list, the rename answer and the PIN answer all go through it, `createProfile`'s answer is unchanged. `PATCH /api/profiles` takes exactly `{ id, name }` or exactly `{ id, pinHash }` (a string in the format, or `null` to clear); both, neither or another key is 400 (`onlyKeys`). For `pinHash`: `findProfile` first (another account's or missing: 404, nothing written); any `pinHash` on a kid, `null` too, is 400 "A kid profile cannot have a PIN." (the table's CHECK is the second line); then `UPDATE profiles SET pin_hash = ? WHERE id = ? AND account_id = ? AND kind = 'adult'`, a missing `changes` is a thrown error (500, never read as success), and the answer is the profile. The server never checks a PIN and never looks inside a hash beyond its shape. A hash or PIN never appears in an error message or a log line (`route` logs name and message only; the validators say "That request was not understood." and do not echo the value).
3. **PIN and hash.** The PIN is exactly four ASCII digits kept as text (`/^[0-9]{4}$/`, never a number; `0042` stays). `src/sync/pin.ts` makes `pbkdf2$<rounds>$<salt>$<hash>`: PBKDF2-SHA256, 200,000 rounds, 16 random salt bytes as 22 base64url characters, a 32 byte result as 43. The stretching core is shared with `deriveKey` (`src/sync/account-rules.ts:44-49`), and **the refactor must keep the three existing guards green** (11.1: `tests/cloud-rules.test.ts:70`, `:114-122`, `:141-143`); this slice adds no `deriveKey` test of its own. The checker accepts rounds 100,000 to 1,000,000 (both ends included, so a hash made with another round count still checks), uses a plain comparison (a screen lock does not need a constant-time one: anyone who holds the hash can try every PIN offline), and returns false, never throws, for any text that is not the format. The format rule (a regular expression) lives in `profiles.ts` beside the name rule, because the server validator and `parseProfile` both need it; the hashing lives in `pin.ts`.
4. **Wrong tries (section 3, decision 5, with the rules it left open).** One record `pin-tries` `{ count, until }` in the device's IndexedDB, through two new exported functions `loadTries` and `writeTries` in `local.ts` (like `loadRoster` and `writeRoster`), shared by every profile and every gate. **Every try reads the record first (the wait check), and counting reads it again and writes it back**, so two windows share one count (a race of a few milliseconds between that read and write can lose one count: accepted). **There is no copy of the count in memory** (YAGNI: two reviews called it a code path for a storage-blocked browser): a record that cannot be read counts as empty and a write that fails is ignored, so with IndexedDB blocked there is no wait at all (hole, 6e vii). The fifth wrong entry in a row sets `until` to now plus 60,000 ms and the count to 0, flat; **a try made before `until` is refused without computing a hash and does not count** (at `until` exactly it is allowed); **when the wait is over the count starts again at 0** (this is what makes the plan's "about 33 hours to try all 10,000 PINs" true: if the count stayed at 5 a single wrong try would wait again). A right entry clears the record. A stored `until` more than 60,000 ms ahead counts as 60,000 (clock set back); setting the clock forward ends a wait early (accepted: the wait is client state, decision 5); a record that is not `{ count, until }` of finite non-negative numbers counts as empty. One entry is one try however many hashes it is checked against. **A `check` that throws counts as "no match"**, so the entry is a wrong one and is counted (a failing WebCrypto cannot give free tries).
5. **The pad and its logic.** **Decisions and drawing are apart.** `src/sync/lock.ts` holds the decisions as plain functions with their effects passed in, so vitest runs them with no DOM; `src/ui/PinPad.tsx` only draws them.
   - `gateFor(action, openProfile, list)` answers `free`, `never`, or `ask` with a mode and the hashes to check, where `action` is `enter` (opening a profile), `settings`, `dev` or `lock` (change or remove the open profile's own PIN). `enter`: a profile with a `pinHash` asks (`unlock`, its hash), otherwise free. `settings`: an adult profile is free; a kid profile asks (`any-adult`, the `pinHash` of every adult in the list, in id order) when any adult has one, otherwise free. `dev`: a kid profile is `never` (nothing happens); an adult with a PIN asks (`unlock`, its own hash, never another adult's); an adult with none is free. `lock`: an adult with a PIN asks (`unlock`, its own hash); **any other profile (a kid, or an adult with no PIN) is free.** **An unknown list (`null`) means the open profile is the first one, an adult with no PIN.** Kind and PIN of the open profile come from the same `Roster.list`.
   - `tryEntry({ pin, hashes, tries, now, check })` answers in order: (1) read the record; before `until` answer "waiting" at once (no hash, no count); (2) check the entry against the hashes one after another and stop at the first match (a `check` that throws is "no match"): a match clears the record and answers "right"; (3) otherwise count the try as item 4 says (reading the record again first: if another window has set a wait meanwhile nothing is written) and answer "wrong", with `until` when this try set the wait. It makes no network request and never waits for one.
   - **The pad's gate follows the list.** The pad starts a refresh when it opens and on `visibilitychange` to visible (`watchVisible(doc, refresh)`, removed when the pad closes): the start pad calls `refreshStored(username)` (a plain function in `sync/roster.ts`, outside `Roster`, which does not exist yet at that point: it fetches the account's list, stores it with `writeRoster` and returns it), the other pads call `roster.refresh()`. **The pad never waits for the answer**: digits are taken at once and checked against the hashes the pad holds. When an answer arrives, `gateFor` is asked again with the fresh list and the pad applies it: `free` (the PIN was cleared) finishes the pad as a right entry would (`unlock` and `any-adult`: the profile, the developer panel or Settings open; `change`: goes on to the new-PIN steps; `clear`: closes with nothing sent); `ask` with other hashes replaces the hashes (an entry whose hashes are being checked finishes against the hashes it started with, and the next entry uses the new ones); `ask` with the same hashes changes nothing. A request that fails or never answers changes nothing. So after a refresh the old PIN is a wrong entry and the new one is right, as section 6 says.
   - **The pad's step function** (pure, in `lock.ts`) has the states idle, checking and **done**. A right entry, a `free` from a refresh, and Cancel all lead to done, and in done every later event is ignored: a second entry (digits typed while `open()` is still loading the save), a hash result or a refresh answer that arrives late (after Cancel, for example). `open()` is called once, from the one transition into done by a right entry or a `free`. While checking, a second entry is not accepted; a `check` that throws goes back to entry with the wrong-entry signal (and is counted, item 4). Cancel is accepted at any time except in done (also while checking and while waiting) and what it does is in the table.
   - `watchVisible(doc, refresh)` calls `refresh` when the page becomes visible and returns a function that removes the listener.
   - The pad: a full-screen layer, `role="dialog"`. Four dots, digits 0 to 9 in a 3 by 4 grid with a backspace, each key at least 44 px, digits and Backspace from a keyboard (a `keydown` listener on the document, removed when the pad closes; the keyboard is there for desktop browsers and for the browser checks). **Escape does nothing** (an Escape that closed the start pad would open a way past the lock). **It shows no words at all** (CLAUDE.md 7.10: no reading outside Settings and adult menus, and a child meets the pad at the picker): the `lock` picture sits above the dots; a wrong entry or a mismatch shakes the dots (CSS) and clears them; "checking" pulses the dots; a wait shows the `lock` picture with the seconds left as a number. The words ("Enter PIN", "Wrong PIN", "Wait 42 seconds", "Checking") are in `aria-label`s and a visually hidden `role="status"` line for screen readers. No sound, no creature art, no new picture. The worst case of an entry is the hashes of 7 adults (an account has at most 8 profiles and the open one is a kid): **about 0.19 s on the Node figure (7 times 26.3 to 26.6 ms)**; the browser's time and a phone's are measured only in the pad's first build (headless Chromium, desktop) and a phone stays "not checked". Modes and what Cancel does:

   | mode | opened by | checked against | Cancel |
   |---|---|---|---|
   | `unlock` at start | `main.tsx`, before `open()` | that profile's hash | **when the list has 2 or more players and the choice can be kept (`canRemember`, the same condition under which `decideStart` shows a picker, `roster.ts:49`)**: clears the choice and shows the picker again in place (a new picker with a new `opening` guard; no reload); otherwise no Cancel |
   | `unlock` for the developer panel | the seventh tap, adult profile with a PIN | that profile's hash | closes the pad; Settings stay open |
   | `any-adult` | Settings, from a kid profile | every adult's hash, in id order, stopping at the first match | closes the pad; Settings do not open |
   | `set` | the Lock part, no PIN yet | none: two entries that must match | closes the pad; nothing changes |
   | `change` | the Lock part, has a PIN | the current hash (`lock`), then `set` | closes the pad; nothing changes |
   | `clear` | the Lock part, has a PIN | the current hash (`lock`) | closes the pad; nothing changes |

6. **Where the lock applies (decision 4, as built).**
   a. **Opening a profile.** After `decideStart` has chosen a profile (tapped in the picker, remembered across a reload, or the only one) and `gateFor("enter", ...)` asks, `main.tsx` shows the pad (`unlock`) before `open()`; a tap on a picker tile that has a PIN shows the pad instead of opening, and the picker's `opening` guard is set only when `open()` is really called. Nothing is remembered after a right entry (no flag in `sessionStorage` or anywhere), so a reload asks again. The pad follows the list as item 5 says; it hands the newest list it holds to `open()`, so the `Roster` starts with it. **There is no recheck of a wrong entry and no `online` listener** (review 3 scope note S1 and review 4 scope note S-b, both taken): a PIN changed or cleared elsewhere reaches a pad when the list refreshes (the pad opens, the app comes to the front) or at the next start, with no wrong try needed.
   b. **Settings.** One function in `App.tsx` opens Settings for both buttons, through `gateFor("settings", ...)`: an adult profile opens it at once; in a kid profile it reads the list the page holds (`Roster.list`: stored at start and refreshed at start and on coming back to the front, `main.tsx:72`, `:89`): when no adult in it has a `pinHash` Settings open at once, otherwise the pad (`any-adult`) comes first. **Settings' own refresh (`PlayersSection.tsx:138`) runs after Settings has mounted, so it does not feed this gate**; the pad, once up, refreshes through `roster.refresh()` and follows the answer (item 5).
   c. **Developer panel.** `SettingsPanel`'s `tapVersion` keeps counting seven taps and calls `onDev`; **`onDev` in `App.tsx` applies `gateFor("dev", ...)`, which is where the kind check now lives** (today there is none, 11.1): in a kid profile nothing happens, **whether or not any adult has a PIN** (a kid's Settings are free when no adult has one, and the seventh tap must still do nothing there); in an adult profile with a PIN the pad (`unlock`, that profile's own hash) comes first (another adult's PIN does not open it); an adult without a PIN opens it at once.
   d. With no list (a signed out device, or a signed in one that has not met the list yet) the open profile is the first one: an adult with no PIN (`gateFor` says so).
   e. **Holes, by design or by construction (listed so nobody is surprised):** (i) the lock is at the door only: nothing locks again while the game stays open (the page coming back to the front, an idle tablet); (ii) the door and the Settings and developer gates decide by the list the page holds: a PIN set on another device, or any PIN on a device whose stored list predates slice 2, is not asked for on the first open after it is set (the refresh runs right after the game opens, so the next open asks), and a kid's Settings stay free until the held list shows an adult's PIN (it refreshes at start and on coming back to the front, not when Settings open); waiting for the list before deciding was rejected in decision 7 of section 3 and is not reopened; (iii) a device still on the old build has no lock at all until "Update now" is tapped there; (iv) an offline device checks the stored hash, so a PIN changed elsewhere is refused as wrong there, and counts as a wrong try, until its pad refreshes the list (coming to the front online, or a reload); with one player and no Cancel it waits at the pad; (v) the signed out exception of item 7; (vi) a bad hash in the database reads as no PIN for that adult (item 1); (vii) the wait is client state: two windows share it only when they can both reach IndexedDB, with IndexedDB blocked there is no wait, and a clock moved forward ends it; (viii) **the Lock part and its "Set a PIN" read the list the page holds**, so a "Set" typed on a list that does not yet show a PIN made elsewhere overwrites it without asking for the current one (the same family as (ii), and the server never checks); (ix) **a right entry is checked against the hashes the pad holds**: after the owner changes a PIN on the phone, the old PIN still opens a tablet's pad until that pad refreshes (opening, coming to the front); (x) **a device record that cannot be read reads as signed out** (11.1: `loadCloudMeta` and `loadRoster` return null on an error), so the start opens the first profile with no pad, as item 7 says of a signed out device.
7. **A signed out device is not locked (mine, an exception to decision 4's "every time that profile is opened", owner may overrule).** `decideStart` ignores a stored list that does not belong to the signed in username (`roster.ts:46`), so a signed out start has no PIN to ask for, and I leave it so. A device is signed out when the grown-up signs out in Settings, when a session ends (90 days, `auth.ts:8`), before it has met the account's list, or when its device record cannot be read (6e x). What a child can then do, in the first profile, which is an adult's: play the grown-up's game; use Settings, which is free in an adult profile and shows the sign in form (it needs the account password, so the account and the other players stay out of reach); and open the developer panel (no PIN is known to ask), which can erase that profile's game ("Erase everything", two taps, `src/ui/DevPanel.tsx:209-222`), skip time, edit stats and force a hatch or an evolution (`DevPanel.tsx:64-183`; read 2026-12-10). What they change is marked as changed (the Q6 fix) and, when someone signs in as the account again, competes with the account's save under the existing "which game to keep" rule. The alternative I did not take is to ask the stored first profile's PIN even when signed out: Settings holds the only sign in form, so a forgotten PIN on a signed out device would lock the way back in behind itself (the Console cannot reach a device with no session), leaving only clearing the site's data and losing play that was never sent. **The owner decides which of these costs to accept** (11.5).
8. **The Lock part of Settings** (`LockSection`): shown only in an adult profile that is signed in with the list known. No PIN: a "Set a PIN" button (pad `set`). A PIN: "Change PIN" (pad `change`) and "Remove PIN" (pad `clear`). **The warning line lives here** (so only a grown-up's Settings shows it; a kid's Settings, reachable only through an adult's PIN or when no adult has one, do not): "Kids can open a grown-up player that has no PIN.", shown exactly while a kid profile exists and any adult has no PIN. Offline or a refused request: the message says the PIN was not saved and nothing changes (the list is only updated from the server's answer). `Roster.setPin(id, hash)` follows `rename`: one change at a time, an answer that arrives after the account changed is dropped, and the profile it stores is what `parseProfile` read.
9. **Kid Mode's look does not change.** Every mode of the pad except `set` needs a PIN, and the Lock part shows only in a signed in adult profile with the list known, so a signed out Kid save never shows either. The Kid compare visits the room, the Feed tray, the habitat, the arena and the Book of signed out saves (`kid-compare.mjs`), not Settings, the picker or a pad, so its 0 differences says nothing about this slice's screens (those are covered by the new browser script below); I still run it because new CSS rules could reach those Kid pages.
10. **Bundle (owner question 1, default stated).** The pad, the hashing and the Lock part go into the one bundle, as the game's other code does (`vite.config.ts:34-36`: one bundle on purpose, the installed app keeps all of it offline). The build's warning limit then moves to the smallest multiple of 10 kB that is at least 5 kB above the measured main chunk (a measured 653 kB gives 660; if the chunk stays at or under 645 kB the limit stays), and the comment in `vite.config.ts` gets one more sentence. I measure the main chunk at the first build and the figures go in the progress entry. The alternative is a lazy chunk for the pad and the Lock part; it needs a rule for a failed import (fail closed: the profile does not open and says to try online), a check that the chunk is in `dist/sw.js` and that the main chunk lacks the pad's strings, and a case for each, and I would build it only if you ask.
11. **Not built, on purpose:** locking a signed out device (7), locking again while open (6e i), a padlock on the picker's tiles, a PIN for a kid, a PIN set or changed for another profile than the open one, a forgotten PIN reset inside the app (the Console statement in section 9 stays the way), a server-side check or attempt limit (decision 5), removing a profile, soften mode, an `online` listener, a recheck of a wrong entry against a fresh list, a copy of the try count in memory, a reload on Cancel, any timeout or waiting on the network in the pad.

### 11.3 Cases added to section 6 (each browser case names its mutant; a case with none is a unit test)

Browser (`tools/verify/pins-browser.mjs`, real clicks and keys, `page.clock` for time; accounts made through the sign up route against `wrangler pages dev` with a local D1, started and stopped as 11.1 says). The behaviour cases run at 390 x 844, ratio 1, in the mode each needs (a Kid window or an Adult window); only `fit-pad` runs the 320, 360, 390 widths at ratios 1 and 2 and the two landscape windows. **Every case that expects "no pad" or "free" first runs its paired case where the pad does show (same page, same save, the one change being the PIN) and asserts that the thing it expects (the game, Settings, the developer panel) is on screen**, so a build that has no pad cannot pass them. **"A game is open" is read from two signals, the game's own screen (the selector read from `App.tsx` when the script is written) and a request to `/api/save` (the signed in game's first request: `open` builds a `CloudSync` whose `start()` syncs, `sync.ts:119-121`); `pad-pick` asserts both appear after a right entry, so the later "no game opened" checks can see one.**
- `pad-pick`: an adult with a PIN tapped in the picker asks; a wrong entry shakes the dots, clears them and stays; the right one opens that profile's game. Mutant `pick-gate-skipped`.
- `pad-reload`: after a right entry a reload asks again. Mutant `unlock-remembered` (a flag in `sessionStorage`).
- `no-pin-free`: an adult with no PIN opens with no pad (paired with `pad-pick`). Mutant `ask-without-pin`.
- `pad-only-player`: one profile, an adult with a PIN: asks at every start, no Cancel. Mutant `only-player-skips`.
- `pad-cancel`: with 2 or more players Cancel shows the picker in place; a tile tapped at once opens a pad or a game (so a guard that is not renewed fails); **the digits of the right PIN typed after Cancel open nothing: the picker is still on screen, no game screen and no `/api/save` request appear** (the signals `pad-pick` proved); a reload then shows the picker, not the profile (the choice was cleared). **With `canRemember` false (an init script makes `sessionStorage` throw) and 2 players, the start opens the first profile's pad and the pad has no Cancel.** Mutants `cancel-keeps-choice`, `cancel-stale-guard`, `keys-after-cancel` (the document's key listener is not removed), `cancel-without-remember`.
- `pad-late-answers`: on the start pad with 2 players, the pad-open list request is held by `page.route`; Cancel is pressed; the held answer is then released with a list in which that profile has no PIN: the picker stays, no game screen and no `/api/save` request appear. Mutant `late-answer-opens`.
- `pad-keys`: digits and Backspace from the keyboard work like the keys; Escape does nothing while the pad is up (paired: the pad is on screen before and after Escape, and a digit typed after it still counts). Mutants `keys-ignored`, `escape-closes`.
- `pad-no-words`: in every state (idle, wrong entry, wait, mismatch) **the dialog is on screen (its role and its four dots are found) and** its visible text is only digits and no words; the `role="status"` line carries the words. Mutant `visible-words`.
- `settings-kid`: a kid's Settings ask while any adult has a PIN; with two adults who both have PINs either one opens it; a wrong one does not. Mutants `settings-first-adult-only`, `settings-kid-ungated`.
- `settings-kid-free`: no adult has a PIN: no pad (paired with `settings-kid`). Mutant `settings-always-asks`.
- `settings-adult-free`: Settings in an adult profile never ask, with a PIN set on it (paired: the same adult's developer panel asks). Mutant `settings-adult-asks`.
- `dev-adult`: **the account has two adults, each with a PIN**; the seventh tap asks the adult's own PIN, and the other adult's PIN is refused. Mutants `dev-ungated`, `dev-asks-any-adult`.
- `dev-kid`: **the account has a kid profile open and no adult with a PIN (so the kid's Settings are free: the case that the old code lets through)**: the seventh tap does nothing (paired: the same seven taps open it in an adult profile with no PIN). Mutant `dev-kid-opens`.
- `dev-nopin`: an adult with no PIN opens it at once (paired with `dev-adult`). Mutant `dev-asks-without-pin`.
- `tries-wait`: four wrong then right works, and afterwards four wrong again do not wait (the right entry cleared the count); the fifth wrong waits and the fourth does not (`page.clock` is stepped 1 s, 30 s, 59 s, 59.999 s and 60 s after the fifth: the number shown counts down, an entry at 59.999 s is refused even if right and does not extend the wait, an entry at 60 s is accepted); after the wait four wrong and a right one works (the count started again); a reload during the wait still waits. Mutants `wait-not-kept`, `try-during-wait-checked`, `wait-30-seconds`, `wait-59-seconds`, `wait-61-seconds`, `wait-edge-off-by-one`, `fifth-wrong-no-wait`, `wait-after-fourth`, `count-kept-after-wait`, `refused-try-counts`, `right-keeps-count`.
- `lock-flows`: a first PIN is typed twice and a mismatch sets nothing (the first entry is not kept); changing and removing ask the current PIN first. Mutants `set-once`, `set-mismatch-keeps-first`, `change-without-current`, `clear-without-current`.
- `lock-part`: the Lock part shows in a signed in adult profile with the list known and not in a kid profile or signed out; Set, Change and Remove each send the right body (`pinHash` a string, a string, `null`); an offline Set says the PIN was not saved (a hidden status line and no list change). Mutants `lock-part-in-kid`, `remove-keeps-pin`, `offline-pretends-saved`.
- `warning-line`: shown exactly while a kid exists and an adult has no PIN, in each of the four combinations, read in an adult profile. Mutant `warning-any-kid`.
- `gate-refresh` (on the start pad, where the game's own listeners are not yet registered, so a counted list request is the pad's; counted by `page.route`): (1) a PIN cleared on the server before the pad opens: the pad opens, its refresh answers, and the player is let in without an entry; (2) one cleared while the pad is up: after a `visibilitychange` to visible the player is let in without an entry; (3) one changed while the pad is up: after a `visibilitychange` the old PIN is a wrong entry and the new one is right, **with no list request after the refresh's own** (the count of list requests is the same before and after the entries); (4) a `visibilitychange` sends exactly one list request (the delta); (5) a list request that never answers, or fails, does not stop the pad: a wrong entry is counted at once. On the Settings gate of a kid profile: (6) a PIN cleared on the server while the Settings pad is up lets the player in after a `visibilitychange` (here the game's own listener also fetches, so this step reads the behaviour, not the request count). Mutants `gate-no-refresh` (the pad-open answer is ignored), `refresh-not-applied` (a visibility answer is ignored), `visibility-refresh-dropped`, `settings-refresh-not-applied`, `refresh-blocks-entry` (the pad takes no digits until the answer comes).
- `signed-out-free`: a signed out start has no pad even when a stored list has PINs, and with no list the open profile is the first (paired with `pad-pick` on the same device signed in). Mutant `signed-out-asks`.
- `fit-pad`: the pad in each mode, the Lock part and the Settings gate at the three widths and two ratios (Range, not `scrollWidth`; each key at least 44 px; nothing past the window) and on its side (740 x 360, 844 x 390); a contact sheet looked at before the checks are written. Mutant `key-too-small`.

Unit and server tests (vitest), each bullet with its mutants in `tools/verify/mutate-pins-unit.py` (a mutant counts only when its named test fails). A name that appears both in a browser case and in a unit bullet is one fault mutated once in each runner (`mutate-pins-ui.py` and `mutate-pins-unit.py`); each runner must catch it by its own named check.
- PIN text: `1234`, `0000`, `0042` accepted; `123`, `12345`, empty, ` 1234`, `12 34`, `abcd`, `١٢٣٤` (Arabic-Indic digits) refused; a number is never accepted. Mutants `pin-length-5`, `pin-length-3`, `pin-numeric-type`, `pin-unicode-digits`.
- Hash: the format and its lengths; two hashes of one PIN differ (random salt); a fixed vector (a PIN, salt and rounds with the result computed by Node's own `pbkdf2Sync`, independently, at 200,000 rounds); rounds 100,000 and 1,000,000 accepted, 99,999 and 1,000,001 refused by `checkPin` without throwing; bad lengths or characters refused without throwing; the three existing `deriveKey` guards stay green. Mutants `salt-reused`, `rounds-min-99999`, `rounds-min-100001`, `rounds-max-999999`, `rounds-max-1000001`, `hash-rounds-changed` (200,001), `check-throws-on-garbage`.
- Tries (`tryEntry`, with a fake record store and clock): four wrong; the fifth (wait, count 0); the sixth at `until` minus 1 ms (refused, no hash computed, the test counts the calls, and the count stays 0) and at `until` (accepted); four wrong after the wait then right; a right entry clears the count; `until` at now plus 60,000 kept and at 60,001 clamped to 60,000; a record of the wrong shape counts as empty; a record that cannot be read counts as empty and a write that fails is ignored (no copy in memory: the next try starts from the stored count); one entry against three hashes counts once; a `check` that throws counts as a wrong entry; counting reads the record again (a second window's count written between the wait check and the count is kept: the test writes it from inside `check`, and a wait written there is not overwritten). Mutants `wait-edge-off-by-one`, `refused-try-counts`, `count-kept-after-wait`, `right-keeps-count`, `clamp-60001`, `clamp-59999`, `fifth-wrong-no-wait`, `wait-after-fourth`, `tries-not-read-first`, `count-uses-stale-read`, `bad-record-trusted`, `unreadable-record-throws`, `write-failure-throws`, `entry-counts-per-hash`, `throw-not-counted`.
- Gates (`gateFor`): every action on every kind (`enter`, `settings`, `dev`, `lock` against a kid, an adult with a PIN, an adult with none, and an unknown list); `settings` in a kid profile with two adults who have PINs returns both hashes in id order and with one returns that one; `dev` in a kid profile is `never` whether or not any adult has a PIN; `dev` in an adult profile asks that profile's hash only, even when another adult has a PIN; `lock` asks the open profile's own hash and is free for a profile with none; `enter` against a stored list with no `pinHash` is free and against the same list with one is `ask` (the case of 6e ii). Mutants `settings-first-adult-only`, `settings-adult-asks`, `dev-kid-opens`, `dev-asks-any-adult`, `dev-asks-without-pin`, `unknown-list-asks`, `enter-ignores-pin`, `lock-asks-other-adult`, `lock-free-with-pin`.
- `any-adult` order and early exit (with a `check` that records its calls): hashes are checked in id order and checking stops at the first match (the test counts calls: 1 of 3 when the first matches, 3 of 3 when none does). Mutants `any-adult-checks-all`, `any-adult-id-order`.
- Pad steps (pure function): `set` mismatch starts over and sets nothing and does not keep the first entry; `change` needs the current first; `clear` needs the current; a second entry while checking is ignored; a hash that throws returns to entry with the wrong-entry signal; **after a right entry, a `free`, or Cancel the state is done and ignores every later digit, entry, hash result and refresh answer (so `open()` is called once and never after Cancel)**; a refresh answer `free` finishes each mode as item 5 says (`unlock` and `any-adult` open, `change` goes on to the new-PIN steps, `clear` closes sending nothing) and an answer with other hashes replaces them for the next entry only; Cancel is accepted in every mode as the table says (and for `unlock` at start only with 2 or more players and `canRemember`). Mutants `set-mismatch-keeps-first`, `change-no-current`, `clear-no-current`, `second-entry-while-checking`, `throw-stays-checking`, `entries-after-right`, `late-answer-opens`, `gate-swap-mid-check`, `free-ignored`, `free-change-closes`, `free-clear-sends`, `cancel-in-only-player`, `cancel-without-remember`, `cancel-ignored-in-settings-pad`, `cancel-ignored-in-dev-pad`, `cancel-ignored-in-lock-modes`.
- `watchVisible` (with a fake document: an `EventTarget` that also has a `visibilityState` field): calls `refresh` when the page becomes visible and not when it becomes hidden; after the returned stop function no event calls it. Mutants `listener-not-removed`, `refresh-when-hidden`. (That `PinPad` calls the stop function when it closes is wiring that no test reads: it is covered by the code review, and said so in the progress entry.)
- `parseProfile` and `parseProfileList` with `pinHash`: valid, `null`, and each of wrong prefix, rounds 99,999 and 1,000,001, salt or hash one short or one long, characters outside base64url, empty, a 5,000 character string, a kid with a hash, all read as that profile with no PIN and the list kept. Mutants `bad-pinhash-refuses-list`, `kid-hash-kept`, `format-prefix-loose`.
- The fetch path (api functions with a fake `fetch`): a list answer with one bad `pinHash` returns the list with that profile having no `pinHash` (the same as `parseStoredRoster` reads it back); a rename or `setPin` answer with a bad hash returns the profile with none; a list that is not a list is still refused. Mutants `fetch-returns-raw`, `list-not-list-accepted`.
- Server `PATCH`: set, replace, clear (`null`); another account's profile (404, nothing written); a kid (400 for a string and for `null`, and the table's CHECK refuses a direct write); `{ id, name, pinHash }`, `{ id }`, an extra key (400); each bad shape (400); a database that reports no `changes` answers 500; the list and every answer carry `pinHash` only for an adult that has one (a profile with none has no `pinHash` key and no `pin_hash` key); `POST` never carries one; a database error on the way answers 500 and the hash is in neither the answer nor the logged text (a spy on `console.error`); the migrated database (stops at 0003) takes the write. Mutants `changes-missing-is-ok`, `kid-pin-allowed`, `other-account-writes`, `both-keys-accepted`, `null-pinhash-key`, `post-carries-pinhash`, `hash-in-error`.
- Roster: `setPin` is one change at a time, drops an answer that arrives after the account changed, and updates the list and the stored record from the server's answer only; "some adult has a PIN" and "the open profile's kind and hash" are read from the list (an unknown list means the first profile, an adult with no PIN); `refreshStored` writes the stored record only for a good list and leaves it alone on a failed or malformed answer. Mutants `setpin-late-answer-kept`, `setpin-concurrent`, `refresh-stored-writes-bad`.

### 11.4 Gates and order of work

Order: this plan; the cheap-model plan reviews (briefs with the not-defects list; a fifth one on version 5); then the code (`lock.ts` first: it is the part with the most rules, and its unit tests need no browser); a cheap-model code review before any test runs; unit and server tests; the contact sheet and layout script; the browser script and both mutation runners written to `tools/verify/` (`run-pins.sh`, `pins-browser.mjs`, `mutate-pins-unit.py`, `mutate-pins-ui.py`; the runner starts wrangler in its own process group, kills the group in a `trap`, and checks the port is free first), each reviewed before its first counted run; a hand run of every mutant once; the counted runs from one marker, preceded by a review of every commit since the last review; `run-kid.sh` (expected 0 differences, and said not to see this slice's screens); a gate with warnings compared to `main`'s. **At merge, these texts say a PIN does not exist yet and are edited in the same commit** (found by `grep` on 2026-12-10, and the grep is run again at merge over `src`, `functions`, `migrations`, `docs` and `CLAUDE.md`): section 9 of this file (`docs/profiles-plan.md:307`, "nothing writes `pin_hash` yet"), `migrations/0003_profiles.sql:4` ("nothing reads or writes it yet"), `functions/api/profiles.ts:2-4` (the GET, POST and PATCH shapes), `src/ui/SettingsPanel.tsx:2` (the PIN comment), `src/ui/PlayersSection.tsx:2` ("Anyone in Settings can use it in this slice"), `CLAUDE.md:262` ("profiles and then PINs follow"), `docs/known-issues.md:23-24` ("Dev mode has no PIN": closed, with what still lets a child in), and `docs/decisions.md:1228` ("there is no PIN yet"). **Left as written, because they record what an earlier slice did or planned and say nothing about now**: `docs/cloud-saves.md:11` ("Not in (they stay in Phase 5): ... adult PINs") and `docs/adult-sound-plan.md:78` ("there is no PIN yet", the plan of a merged slice); `docs/adult-a1-plan.md:24` (Adult Mode needs no PIN) stays true. The progress entry names the figures from the saved outputs, the PBKDF2 time measured in the first browser build (desktop headless Chromium only: the phone's time is not checked), and what stays "Not checked" (a real phone, a screen reader, browsers other than Chromium, the live D1 write, `PinPad`'s call of the stop function on close).

### 11.5 For the owner

1. **Bundle.** Default: one bundle, the warning limit raised as 11.2 item 10 says. Alternative: a lazy chunk for the pad. Say if you prefer that.
2. **A signed out device is not locked** (11.2 item 7), an exception to decision 4, with the costs listed there (a child can reach the developer panel and the first profile's game; the sign in form still needs the password). Default stands unless you want a PIN there too (the cost is the sign in lockout described there).
3. **The holes in 11.2 item 6e** (nothing locks again while open; a PIN set elsewhere is asked from the second open, and a kid's Settings stay free until the held list shows it; old builds have no lock until updated; an offline device checks the old PIN; a bad hash reads as no PIN; the Lock part's "Set" on a list that does not show a PIN overwrites it; an old PIN still opens a tablet's pad until that pad refreshes; **a device record that cannot be read reads as signed out, so no pad**; with IndexedDB blocked there is no wait). **This plan adds one refresh moment to decision 5's four** (start, coming to the front, the picker opens, Settings open): the pad opening. It makes the lock stricter and can be dropped; it is what lets a pad that is open follow a changed PIN, as section 6 says. **Version 5 does not recheck a wrong entry against a fresh list** (versions 3 and 4 did): a PIN changed or cleared elsewhere reaches a pad when it refreshes, not at the next wrong entry.
4. **Before the merge:** in the D1 Console run `SELECT pin_hash FROM profiles;`. It should answer with empty cells; "no such column" would mean migration 0003 did not run in full, and with this slice's code the picker's list, every rename and every save for a profile other than the first would fail at once (they all select `pin_hash`: 11.1), not only the first PIN save. A forgotten PIN is cleared by the statement in section 9, and a device lets that player in when its pad next refreshes (the app brought to the front, or reloaded). After the merge, each device needs "Update now" in Settings before it has the lock.

### 11.6 Review log

Plan review 1 (cheap-model reviewer on version 1 at 7bee599; 18 findings and 5 scope notes; the report text is saved as `review-pins-plan-1.md` in the session scratchpad). I checked the claims that needed code (`tests/cloud-rules.test.ts:70` and `:113-121`, `vite.config.ts:34-37`, `auth.ts:8`, the `opening` guard at `main.tsx:33-35`, the `Roster` built at `:64`, the listener at `:85`) before acting. Dispositions: 1 accepted and stated as a hole (6e ii), with a unit case; 2 accepted, labelled an exception to decision 4 (item 7; its cost sentence was wrong again and was rewritten after review 2); 3 same as 1; 4 moot (the lazy chunk is no longer the default; the fail-closed rule is in the alternative, item 10); 5 accepted and stated, then changed after review 2 (item 1); 6 fixed (item 4); 7 accepted and stated (6e iv); the `online` refresh it led to was dropped after review 3; 8 fixed (Cancel, `refreshStored`, the pad's own listener), then Cancel became in place after review 3; 9 fixed, then changed after review 2 (sequential, early exit); 10 fixed (new mutants and cases, `page.clock`, no Escape); 11 fixed (the warning line's place); 12 fixed (the pad shows no words); 13 accepted and stated (6e iii); 14 fixed, corrected after review 2 and again after review 3 (the guard it described exists, 11.1); 15 fixed (wording); 16 fixed (the one bundle stays, the limit is raised, the comment is cited); 17 added to the order of work; 18 accepted and stated (item 4). Scope notes: the lazy chunk is dropped as the default; the memory copy of the count stays (dropped after review 3); Escape dropped as a key (kept as a "does nothing" case); the "checking" state stays; a kid's `null` is a 400.

Plan review 2 (cheap-model reviewer on version 2 at b7be269; 19 findings and 5 scope notes; saved as `review-pins-plan-2.md`; it found 14 of the 18 dispositions of review 1 true of the text and 4 not). I checked the code claims (`tests/cloud-rules.test.ts:114-122`, `main.tsx:38` and `:43`, `local.ts:33` and `:42` private, the `lock` icon, `AccountSection`'s sign in form) before acting. Dispositions, one per finding, **as corrected after review 3 and review 4 (version 3 had called all 19 fixed; four were not met in it)**: 1 fixed in version 3 by a recheck of a wrong entry and a fetch when the pad opens; **version 5 drops the recheck (review 4 S-b) and keeps the fetch when the pad opens and on `visibilitychange`, with the pad's hashes following the answer (item 5)**; 2 fixed: each try reads the record first (item 4), the forward-clock and two-window limits are in 6e vii; 3 **not met in version 3, closed in version 4**: the lenient rule was written for `parseProfile` but a refresh kept the raw JSON (`cloud.ts:100-107`); the api functions now return the parser's output (item 1, unit `fetch-returns-raw`); 4 fixed: the parallel claim is dropped, `any-adult` is sequential with early exit; 5 fixed (`pad-cancel` taps a tile at once; Cancel is now in place, and a navigation check is no longer part of it); 6 fixed (`right-keeps-count`); 7 fixed (59 s, 59.999 s, 60 s steps, rounds 100,000 and 1,000,000 accepted, the 60,000 and 60,001 cap); 8 fixed: the rule now reads "the smallest multiple of 10 kB at least 5 kB above the measured chunk"; 9 fixed (item 7 names the sign in form, the developer panel and the sign in competition, and says the owner decides); 10 fixed: the pad shows no words in any state; 11 fixed (`set-mismatch-keeps-first`, one step per refresh trigger); 12 fixed (`changes-missing-is-ok`); 13 **the reviewer's claim was wrong and so was my version 3 edit**: it said the default-rounds path of `deriveKey` is unchecked, but `tests/cloud-rules.test.ts:141-143` ("uses 600,000 rounds unless told otherwise") checks it; that reviewer had not read that line (its unread list started at `cloud-rules.test.ts` 60-125), and I had read `:114-122` only; version 4 struck the "default-rounds test added" and cites `:141-143` (item 3, 11.1); 14 fixed (the modes and Cancel table); 15 **(b) was not met in version 3**: the `listeners-removed` browser case could not pass on a correct build, because the game's own `visibilitychange` listener (`main.tsx:85-91`) also fetches the list; **(b) is only partly met in versions 4 and 5**: the removal inside `watchVisible` is unit-tested, and `PinPad`'s call of the stop function is wiring that no test reads (11.3 says so); (a) and (c) fixed (`keys-after-cancel`, a hash that throws returns to entry); 16 **not met in version 3 for `pad-no-words`**: it had no positive pairing; the dialog is now asserted on screen in every state (11.3); 17 fixed (the Settings gate reads `Roster.list`, 6b); 18 fixed (wording); 19 fixed (cites and the version sentence). Scope notes: the picker's padlock is dropped; `run-kid.sh` stays, with the reason in 11.2 item 9; the parallel check is dropped; the browser matrix is limited to `fit-pad`; the memory copy of the count stays (dropped after review 3).

Plan review 3 (cheap-model `reviewer` on version 3 at 331da5c; 18 findings and 8 scope notes; saved as `review-pins-plan-3.md` and recounted from it, 18 numbered findings). Code claims checked before acting: `SettingsPanel.tsx:41-47` (no kind check, 11.1), `cloud.ts:100-107` and `roster.ts:197-201` (raw), `main.tsx:85-91` (the game's listener fetches), `tests/cloud-rules.test.ts:141-143` (the test exists), no timeout in `src/sync`, no `online` listener, `PlayersSection.tsx:138` (Settings refresh on open), `db.ts:57-62` and `functions/api/profiles.ts:13` and `:28` (rows returned as they are), `migrations/0003_profiles.sql:4`, `functions/api/profiles.ts:2-4`, `DevPanel.tsx:209-222`. The report has no "FILES NOT READ" section, which the brief required; its UNVERIFIED NOTES say "`src/sync/sync.ts` not read", "PlayersSection: ... not read (only line 2, which matches the plan)" and, for `AccountSection`, "only the definition at AccountSection.tsx:141 was seen". Dispositions, one per finding: 1 fixed: `tapVersion` has no kind check today, so the kind check is now in `gateFor("dev")` and 6c, and `dev-kid` runs with no adult PIN in the account; 2 fixed: the api functions return the parser's output (item 1), unit `fetch-returns-raw`; 3 fixed: the visibility half moved to unit tests of `watchVisible`, the `online` listener is dropped (scope note S1), and the browser list-request counts run on the start pad; 4 accepted and stated as hole 6e ix and in 11.5 item 3; 5 fixed: the reviewer was right and my claim was wrong, the test exists at `:141-143`, the claim and the added test are struck (item 3, 11.1); 6 fixed: the review 2 dispositions above are corrected; 7 fixed: the Escape clause stays (an Escape that closed the start pad would be a way past the lock) and has the mutant `escape-closes`; 8 fixed by removing the cause: Cancel is in place, so no reload is pending, and `keys-after-cancel` asserts the picker stays and no game screen or `/api/save` request appears; 9 fixed (`pad-no-words` asserts the dialog is on screen in every state; the visibility step runs on the start pad); 10 fixed in version 4 (14 hashes with a recheck), **moot in version 5, which has no recheck (7 hashes, about 0.19 s)**; 11 fixed in version 4 (a 5,000 ms limit on the recheck), **moot in version 5: the pad never waits for the network**; 12 accepted and stated (11.5 item 3: the plan extends decision 5's refresh moments, now by one); 13 fixed in version 4, **moot in version 5**; 14 accepted and stated as hole 6e viii; 15 fixed (the selects gain `pin_hash`, one mapper drops a NULL); 16 fixed in version 4 and extended after review 4 (11.4); 17 fixed in version 4 (`lock.ts`, a named mutant per unit bullet) and completed after review 4 (it was not true of every bullet); 18 fixed (`:209-222`). Scope notes: S1 taken (no `online` listener); S2 taken (Cancel in place: no reload, no `cancel-no-reload` mutant); S3 taken (no in-memory copy of the count; with IndexedDB blocked there is no wait, 6e vii); S4 kept (the Kid compare stays: new CSS could reach Kid pages, item 9); S5 kept (the hub rule measures layouts at ratios 1 and 2); S6 not taken (finding 7 got a mutant); S7 declined (the cases stay apart so a mutant's failing check names one rule); S8 no action.

Plan review 4 (cheap-model `reviewer` on version 4 at e10b10d; 16 findings and 5 scope notes; saved as `review-pins-plan-4.md` and recounted from it, 16 numbered findings). One of its Bash calls (a `mktemp` for a scratch path) was refused by the permission classifier and nothing was written, by its own account. Its "FILES NOT READ" says it did not read `src/ui/AccountSection.tsx`, `src/ui/DevTree.tsx`, the rest of `src/sync/sync.ts`, `tools/verify/kid-compare.mjs` beyond a grep, and `docs/progress.md` before its last section, among others. Code claims checked before acting: `roster.ts:45-52` and `:116-118` (no picker when a choice cannot be kept), `local.ts:83-89` and `:100-106` (null on any error), `db.ts:68-70`, `PlayersSection.tsx:138`, and the stale lines `known-issues.md:23-24`, `decisions.md:1228`, `cloud-saves.md:11`, `adult-sound-plan.md:78`. Dispositions, one per finding: 1 fixed (the pad has a done state: Cancel is accepted at any time, and a hash result or refresh answer that arrives after it is dropped, item 5; browser `pad-late-answers`, mutant `late-answer-opens`); 2 fixed (the same done state after a right entry or a `free`, so `open()` is called once; unit `entries-after-right`; the browser cannot force the timing, so it is a unit test); 3 accepted and stated (hole 6e x, item 7, 11.5 item 3); 4 fixed in the text (Settings' own refresh runs after the gate, 11.1 and 6b; the pad refreshes when it is up and follows the answer; the remaining case is hole 6e ii); 5 fixed (Cancel at the start pad needs `canRemember`; `pad-cancel` step and mutant `cancel-without-remember`); 6 moot (the recheck that made the window 5 s is dropped; counting still reads the record again, unit `count-uses-stale-read`); 7 fixed (`lock` is free for a profile with no PIN, and a `free` from a refresh is defined for each mode, item 5); 8 fixed (the pad does not wait for the open refresh; the answer is applied when it comes; `refresh-blocks-entry` and `gate-no-refresh`); 9 fixed by following the owner's line 258 of section 6: the pad's hashes follow a refresh (`refresh-not-applied`); 10 fixed (11.4 now lists `known-issues.md:23-24` and `decisions.md:1228`, and says why `cloud-saves.md:11` and `adult-sound-plan.md:78` stay); 11 fixed (the `timeOrigin` check is removed from `pad-cancel`); 12 fixed (every unit bullet now names mutants for each rule it states; the `decideStart` bullet is folded into the gates bullet as `enter-ignores-pin`); 13 fixed (neighbour mutants for the 60,000 clamp, the rounds bounds, the PIN length, the fifth try, and the 200,000 rounds; the 5,000 ms limit is gone with the recheck); 14 fixed (11.5 item 4 says the picker and every non-first save would fail); 15 fixed (review 2's #15 (b) is recorded as partly met); 16 fixed (a `check` that throws counts as a wrong entry; unit `throw-not-counted`). Scope notes: S-a kept (it is what makes a pad that is open follow the list, as section 6 says); **S-b taken (the recheck is dropped)**; S-c kept (the keyboard serves desktop browsers and the browser checks); S-d moot (no recheck); S-e declined again (a copy in memory for blocked IndexedDB; the gap is listed in 6e vii and 11.5 item 3).
