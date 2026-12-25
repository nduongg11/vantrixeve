# PEAKZONE – Stable identity, call and chat fixes

## What this update changes

- Reuses the same `guest_sessions.id` and `user_id` for the same normalized phone number at the same venue (`court_code`).
- Because `pz_lobby_members.session_id` is unique and the lobby join RPC upserts on that key, the lobby member ID is reused as well. Logging out on the device does not insert a new guest-session/member row on the next login.
- A normal logout only clears the local bearer token. It does not delete the guest profile, player history, matches, chat events, call logs, or community data.
- Previously-created duplicate session rows are not deleted. On the next login, one non-revoked row is selected as the canonical row and other active duplicate session rows for the same venue/phone are marked expired; their historical records remain in the database.
- An explicitly revoked identity is not silently reactivated. Existing room kick rules are still enforced.
- Guest login in the current PEAKZONE form asks for a phone number but does not verify ownership with an OTP. Therefore the stable identity is based on the entered phone number, not proof that the user controls that number. Do not describe it as a verified phone unless OTP verification is added.
- Community posts show up to two comment previews; the full list opens from the comment control.
- Reaction choices are hidden behind one reaction control and reveal the four choices (heart, haha, sad, angry) when tapped.
- Existing call/chat migrations 46 and 47 are included in the source tree. Call status logs use `Người nhận từ chối` and `Gọi nhỡ` in the corresponding private thread.

## Supabase SQL

Run `database/48_peakzone_reuse_guest_identity.sql` once in Supabase SQL Editor after the existing guest-session phone-binding migration (SQL25). This is SQL; do not paste `supabase/config.toml` into SQL Editor.

If SQL46 and SQL47 have not yet been applied in the project, apply them first because they provide former-member call resume and single-thread/call-history behavior. Do not rerun migrations already successfully applied.

## Website deploy

Deploy the complete `xevesanvantri-main` folder to the existing Netlify site `https://xevesanvantri.netlify.app`. Do not deploy only one JavaScript file. The updated `index.html` includes cache-busting versions for the changed scripts.

## Important safety and preservation notes

- No existing guest session, player profile, match, chat event, call history, or community content is deleted by SQL48.
- Old duplicate rows remain for historical traceability; new logins reuse one canonical non-revoked row per venue/phone.
- If the latest identity row was explicitly revoked, the login is rejected rather than bypassing the owner's revocation.
- Native call reliability, offline ringing and push delivery still depend on the user having registered a push subscription and on browser/OS support. This source update is not proof of successful production delivery.
- Supabase SQL and Edge Functions must be deployed separately; this bundle is source code and is not itself a production deployment.
