# iCare video call pilot — isolated staging only

This is a local-network, browser-based Papa ↔ active, PIN-linked nurse pilot. Either person may invite the other while both are signed in and iCare is open in the foreground. The receiver first accepts; each person then independently taps **Join with camera & mic**. Closing, hiding the app, signing out, or hanging up stops local tracks immediately. No calls are recorded; there are no browser push, lock-screen notifications or emergency alerts. No PT or OT access.

### Privacy and limits
- WebRTC encrypts media in transit, directly between the two browser peers. Peer identities depend on the authenticated app and infrastructure; do not advertise a stronger end-to-end verification or an external relay.
- The isolated Supabase project relays a bounded SDP offer/answer only between exact participant accounts *and* their currently authenticated sessions. Invitations expire after 45 seconds and calls after 15 minutes. SDP is cleared on an acknowledged exchange or hang-up. Schedule the isolated-database cleanup function before enabling the pilot; expired rows remain on disk until pruned.
- STUN/TURN servers are intentionally empty. A common network with peer traffic allowed is required and still is not guaranteed (guest Wi-Fi may block peers; mDNS/browser restrictions can interfere). Different Wi-Fi networks or cellular generally need TURN, which is not provisioned. Never expose static TURN credentials in client code; any future provider, private/signaled ICE discovery and cost decisions require separate review.
- Phones need app-origin camera and microphone grants. Test real Safari/iPhone and Android explicitly before anyone relies on the feature.
- No real care accounts, host, database, messages or devices were used in verification. Do not enable on a production build.

### Review/build
1. Use the isolated branch/worktree. To integrate source into a disposable copy of iCare v16:
   `python3 icare-finish/merge-video-pilot.py PATH_TO_DISPOSABLE_V16_COPY --isolated-media-headers`
   Omit the final option to keep the existing camera/mic permission headers unchanged.
2. Test locally:
   `ICARE_BUILD_LIVE=true node tools/build.mjs`
   `node --test test/*.test.*`
   `CARE_SMOKE_NPM_PREFIX=ABSOLUTE_PATH_TO_DISPOSABLE_DEPS node test/video-db.mjs`
   `python3 test/video-ui.py`
   The UI harness uses two independent browser contexts with the test-only Chromium loopback ICE flag and synthetic audio/video. It does not prove performance on physical phones.
3. If approved to host a *separate synthetic pilot*, hardware/media headers must stay same-origin on that HTTPS site. Use existing iCare production-mode configuration variable names only against the isolated pilot site's own synthetic database, owner, and origin; never reuse production credentials or data. The backend remains disabled unless both `ICARE_ENABLE_VIDEO_PILOT=true` and `ICARE_VIDEO_PILOT_ORIGIN` equals that exact isolated site's `ICARE_LIVE_ORIGIN`. The database migration starts with all teams disabled; its SQL maintenance owner may insert an enabled row into `care_video_private.allowed_teams` for the isolated synthetic team. Do not enable these on the real site/team.
4. Before enabling that synthetic team, configure a database-maintenance job to run `select care_video_private.prune();` at least once a minute. Check that it removes expired calls, including their SDP. Approve project-specific scheduled maintenance separately; no job or service has been configured here.

### Remote-network mode (staging)
- Provision an approved Cloudflare Realtime TURN key. Keep its ID and API token only in server-side Functions secrets, never in chat, frontend assets, logs, screenshots, or source control. Set environment variables ICARE_TURN_KEY_ID and ICARE_TURN_KEY_TOKEN; set ICARE_VIDEO_MODE=remote only in the isolated pilot. With either key missing or invalid, remote mode does not show the Video button. All prior opt-in gates remain required.
- The server requests a 20-minute relay grant only after matching the accepted call against the exact signed-in Papa or nurse session. Each participant has up to three reservations at least eight seconds apart. The provider request includes only the credential lifetime; no account names, medication data, message body, or call ID. The relay will see traffic metadata and encrypted WebRTC packets. There is no recording. Browsers use only the provider's allowlisted UDP 3478 and TLS 443 TURN endpoints and use relay-only candidates.
- Test first with synthetic data on two physical phones, one on cellular and one on Wi-Fi. Verify real two-way audio and video, deny-camera handling, hangup, app switch, and reconnect/failure prompts. Complete the signaling cleanup check and confirm permitted privacy/processing terms before real care use. No provider account, keys, or live calls have been activated by this change. Cost, network quality, and account approval are separate from automated local tests.

### Metered no-card alternative for a synthetic phone test only
Set ICARE_VIDEO_MODE=remote-metered and ICARE_METERED_APP_SLUG to the isolated Metered project name. The private Netlify Functions-only secret ICARE_METERED_TURN_CREDENTIAL_KEY must be a per-credential retrieval API key, never a Metered account secret or a project-wide key. Pre-create a provider-expiring credential just before the test, allow at least two minutes for it to propagate, and supply its absolute ISO expiry as ICARE_METERED_TEST_EXPIRES_AT. The test relay is available only with 16 to 120 minutes remaining at request time, in addition to authenticated accepted-call limits and the independently configured test-site and synthetic-team gates. Delete/revoke the credential after testing. Never use this short-lived shared test credential for real care. No patient information should be used on the synthetic test site or with Metered.
