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
