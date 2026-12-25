# PEAKZONE – Guest tournament registration and information

## What changed

- Restored an always-visible **Đăng ký** destination on the guest bottom navigation. The section now includes a clear **Xem giải đang mở & đăng ký** shortcut. Existing court-booking controls remain available when that separate feature is enabled.
- Added a **Giải đấu** destination to the guest bottom navigation.
- The guest-facing tournament page displays published tournaments with description, cover image (when returned by the API), start date, venue, registration deadline, entry fee, capacity, prize, categories, status, and actions to view details or register.
- After a successful submission, the user is returned to the tournament overview and sees their registration state and progress: submitted, host approval, group draw, group schedule, and knockout publication. Links to the group table, schedule, and knockout appear once the host has created those objects.
- Tournament registration still uses the existing signed-in PEAKZONE account/session. No new database table, migration, secret, or Edge Function change is required for this UI change.

## Important tournament workflow

A successful registration does **not** immediately generate a group table or knockout bracket. The expected sequence is:

1. The player submits a registration. Its initial state is **Chờ chủ sân duyệt**.
2. The venue owner approves it.
3. The owner locks the registration list and creates the group draw/schedule.
4. Players can view the published group tables and group-stage schedule.
5. After the group results are complete, the owner creates/publishes the knockout bracket. Players can then view the bracket and later the confirmed results.

This prevents showing a fake or premature bracket before the organizer has approved entries and configured the draw.

## Files changed

- `index.html` – adds guest registration shortcut, guest tournament information section, and the five-item guest navigation.
- `assets/js/27-peakzone-tournaments.js` – renders the guest tournament list, routes details/registration actions, and shows the participant progress panel.
- `tests/peakzone-tournament-login-only-smoke.test.cjs` – updates the cache-busting expectation and checks the guest navigation.
- `tests/peakzone-guest-tournament-tabs.test.cjs` – verifies the new guest-facing registration and information UI.

## Deployment

1. Extract this ZIP.
2. Upload the complete `xevesanvantri-main` folder (the folder that directly contains `index.html`) to the existing Netlify site.
3. Keep the current site/domain `https://xevesanvantri.netlify.app`.
4. No SQL migration or Edge Function redeploy is required for these UI-only changes.
5. Hard refresh the site with `Ctrl + Shift + R` after deploy.

This package has passed JavaScript syntax checks, 8 automated smoke tests, and the tournament bracket/BYE test in the local workspace. It has not been deployed to production or tested with live user accounts in this turn.
