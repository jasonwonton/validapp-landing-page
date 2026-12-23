# Six7 iOS → PWA parity and release matrix

Last audited: September 7, 2026, at web-v88. Much has shipped since, so a row
marked Partial or Missing may be done: check the code and its tests (the table in
[AGENTS.md](AGENTS.md)) before you rely on one.

Upload configuration follow-up: [production and staging R2 CORS verified](PRODUCTION_STAGING_UPLOAD_CORS_2026-09-07.md). Both exact origins now pass signed-PUT preflight; untrusted origins and DELETE remain denied. This resolves the v88 storage-policy blocker, not the separate production hosting or real-account upload acceptance gates.
Photo controls and call history: [web-v88 fixes and historical storage upload blocker](PHOTO_UPLOAD_CALL_HISTORY_2026-09-07.md). Filters removed at user request; retention icons aligned; call history uses authoritative backend rows. Direct browser uploads remain **Partial / Not yet tested** end to end: CSP and live storage preflight are now corrected, but a real signed upload/finalize/send still needs verification. Do not treat fixture upload tests as real storage validation.
Call feedback: [web-v87 native outgoing ringback and explicit outcomes](docs/archive/CALL_RINGBACK_2026-09-07.md). Physical audio routing and real-account staging-to-iOS acceptance remain unverified.
Calls, voice and stickers: [web-v85 private call initiation and native-style interactions](docs/archive/CALLS_VOICE_STICKERS_2026-09-07.md). Calls are enabled only for private staging smoke testing when the backend master flag is on; public readiness remains gated.
Chat composer: [web-v84 keyboard, inline microphone, photo review and sticker placement](docs/archive/CHAT_COMPOSER_POLISH_2026-09-07.md).
Screen-level parity remains Partial; physical keyboard/camera/recording acceptance is still required.
Staging auth smoke test: [web-v83 opt-in signup and rejection diagnostics](STAGING_AUTH_SMOKE_2026-09-07.md).
Public rollout, real-device acceptance and the cause of historical HTTP 400 rejections remain open.
Android passkeys: [domain compatibility and interrupted signup](docs/archive/ANDROID_PASSKEY_RELIABILITY_2026-09-07.md)
tracks the frontend-only `web-v82` mitigations. Browser/device acceptance and public rollout remain open.
Feed sender labels: [native grade / gender product emoji](docs/archive/FEED_SENDER_PARITY_2026-09-07.md)
tracks private `web-v81`, including compact typography and grade-privacy fallbacks.
Chat scrolling: [automatic history and reading-position repair](docs/archive/CHAT_SCROLLING_2026-09-07.md)
tracks private `web-v80`: no normal pagination buttons, pixel-preserving history,
bounded rolling pages and a deliberate Latest shortcut. Physical touch acceptance remains open.
Memento: [native gate and quieter capture](docs/archive/MEMENTO_GATE_POLISH_2026-09-07.md)
tracks the camera-highlight fix, direct Skip and removal of sequencing narration
for private `web-v79`; access remains server-owned and physical acceptance open.
Classmates / Stories: [screenshot correction and Add Story diagnosis](docs/archive/CLASSMATES_STORIES_AUDIT_2026-09-07.md)
tracks readable shared pickers and the empty-feed creation fix in `web-v78`.
Stories remains disabled in the private gateway pending its release gates.
Poll detail: [screenshot-driven appearance correction](docs/archive/POLL_DETAIL_APPEARANCE_2026-09-07.md)
fixes dark-mode contrast, oversized artwork and selection overlap for private
`web-v77`; physical-device visual acceptance remains open.
Latest frontend follow-up: [chat camera / inbox / profile audit](docs/archive/CHAT_CAMERA_PROFILE_AUDIT_2026-09-07.md)
tracks camera-first message capture, native inbox priorities and tint, peach
Memento/sticker controls, and profile affordance fixes for private `web-v76`.
Physical-device acceptance and public readiness remain open.
Authorities: the current Swift client and the Six7 backend contracts. The backend remains authoritative for identity, membership history, moderation, reciprocity, idempotency, notification eligibility, and media lifecycle.

Interface artwork follow-up: [UI_ASSET_PARITY.md](UI_ASSET_PARITY.md) records the
`web-v71` removal of decorative UI emoji, three additional real iOS artwork imports,
portable vector alternatives, preserved user/reaction emoji, and private-only rollout.
This does not close the physical-device or whole-experience release gates.

September 7 Memento send correction: the additive secondary-upload API patch
and simplified `web-v72` capture/review are now live on private staging.
Real-origin contract, file-hash and synthetic camera checks pass; intended-account
physical-device sending remains an acceptance gate. See
[MEMENTO_SEND_FIX_2026-09-07.md](docs/archive/MEMENTO_SEND_FIX_2026-09-07.md).

## Status contract

**Experience audit correction:** passing API/demo tests is not native-quality
parity. [UI_EXPERIENCE_AUDIT.md](UI_EXPERIENCE_AUDIT.md) records the current
consumer-surface visual/interaction assessment; every major surface remains
Partial pending the stated gates. The feature rows below retain their narrower
implementation evidence, not a claim that the whole screen feels like iOS.

`Parity` uses exactly one of these values:

- **Equivalent** — the meaningful iOS journey and server safety rules are represented on web.
- **Partial** — a useful, safe web journey exists, but an iOS behavior or required reliability layer is absent.
- **Missing** — iOS has the capability and the PWA does not.
- **Native-only** — the browser cannot offer the same reliable primitive; the documented alternative is deliberate.
- **Not yet tested** — implementation may exist, but there is not enough evidence to classify it.

`Release` is **Production-ready** only after its automated, final-origin, observability, rollback, and physical-device gates pass. Otherwise it is **Not yet tested**. An `Equivalent` implementation is not automatically releasable.

## Chats and Mementos

September 7 chat hierarchy correction: [CHAT_IOS_FLOW_AUDIT_2026-09-07.md](docs/archive/CHAT_IOS_FLOW_AUDIT_2026-09-07.md)
tracks the post-capture cleanup, header progress/streaks, dedicated history and
sticker picker. Screen-level parity is still Partial; the narrower functional
rows do not imply native-quality or physical-device sign-off.
The frontend-only update is live on private staging as `web-v75`: 865 local
browser tests pass (11 explicit platform skips), all hosted browser jobs pass,
and real-origin checks pass without account writes. Capture/history use the
authoritative per-chat `viewer_has_shared`, not the global posted-today flag.

| Journey / invariant | Parity | Release | Evidence and remaining gate |
| --- | --- | --- | --- |
| Chat list, unread counts, pagination | Equivalent | Not yet tested | Pixel 7 and desktop Chromium automation pass; final-origin load and large-account paging remain. |
| Direct-message creation | Equivalent | Not yet tested | Uses the released `/chats` contract; physical-device and production canary remain. |
| Named group creation | Equivalent | Not yet tested | Automated create/open/list journey passes. |
| Group invitations: list, accept, decline | Equivalent | Not yet tested | Invitation rendering plus accept/decline contracts and the destructive decline journey are automated; production membership-history audit remains. |
| Group rename and invite members | Equivalent | Not yet tested | Owner journey automated. |
| Remove members / leave group | Equivalent | Not yet tested | Owner removal and member leave reload the authoritative roster/list in browser automation; production membership-history assertions remain. |
| Text messages | Equivalent | Not yet tested | Optimistic send reconciles by stable `client_request_id`; physical offline/reopen gate remains. |
| Replies | Equivalent | Not yet tested | Reply context and contract exercised in Playwright. |
| Reactions | Equivalent | Not yet tested | Add/remove, summary, and authoritative named reactor detail use the iOS contracts. |
| Typing indicators | Equivalent | Not yet tested | Ephemeral backend contract is used; two-device timing and reconnect test remain. |
| Read state / unread badge | Equivalent | Not yet tested | Through-sequence writes, badge reconciliation, per-message read state, and named reader detail use authoritative membership sequences. |
| Hide for me / unsend | Equivalent | Not yet tested | Browser coverage proves per-user hiding and content-free authoritative tombstones, including the sender's post-unsend history; production membership-history smoke remains. |
| Chat report | Equivalent | Not yet tested | Existing moderation endpoint and its authenticated request contract are automated; production moderation-queue smoke test remains. |
| Block from chat context | Equivalent | Not yet tested | Chat member controls now call the existing authoritative account-wide block endpoint; cross-client membership-history smoke remains. |
| Per-chat notification level | Equivalent | Not yet tested | `all`, `daily_only`, and `muted` use the iOS contract; repeated UI changes and the shared APNS/Web Push eligibility matrix are automated. |
| SSE foreground realtime | Partial | Not yet tested | Named `chat` events, cursor continuation, bounded deltas, and authoritative reconnect repair are automated; two-device timing, proxy interruption, and capacity soak remain. |
| Exact chat deep link | Equivalent | Not yet tested | `?tab=chats&chat=<id>` restore is automated. |
| Exact message / Memento deep link | Equivalent | Not yet tested | Web Push carries `chat` plus `message`; cold-start restore highlights and scrolls to that authoritative chat message. Final-origin push proof remains. |
| Exact Story deep link | Equivalent | Not yet tested | `?story=<id>` resolves from the authoritative feature-gated feed after sign-in and is automated; final-origin Story notification routing remains. |
| Exact call deep link | Equivalent | Not yet tested | Expiring Web Push and foreground call events route to `?tab=chats&chat=<id>&call=<id>`; the cold-start contract is automated and final-origin tray proof remains. |
| Pending text after refresh/reopen | Equivalent | Not yet tested | User-scoped IndexedDB outbox is capped at 50/user and 200/global, expires at 7 days, retries at most 8 times with bounded backoff, and reuses the same request ID. Physical killed-tab recovery remains. |
| Pending text after logout/deletion request | Equivalent | Not yet tested | Both text and media outboxes are erased for that user; automated coverage passes and final-origin verification remains. |
| Daily Memento capture and JPEG preparation | Partial | Not yet tested | Replaced picker-first inputs with live camera preview, shutter, sequential views, camera switching, retake and explicit single-view/library alternatives. Two swappable 1080×1440 composites retain the existing backend lifecycle. Real lens/orientation, device camera and interrupted capture acceptance remain; simultaneous iOS dual-camera capture is not claimed. |
| Memento upload/finalize/publish | Partial | Not yet tested | Secondary authenticated proxy fix is live; native direct defaults remain unchanged. Real XHR under production CSP, backend ownership/expiry/size checks and live API schema pass. Prior demo tests bypassed the real PUT and overstated readiness. Stable request IDs, one session/finalize/publish and bounded recovery remain; physical intended-account send/interruption checks are still required. |
| Memento reciprocity gate | Equivalent | Not yet tested | Locked message bodies stay out of the DOM; unlock journey passes in all four lab projects. |
| Skip Memento for today | Equivalent | Not yet tested | Uses the same authoritative daily-row skip endpoint and unlocks without fabricating a post. |
| Seven-day Memento history | Equivalent | Not yet tested | Dedicated header-opened gallery with a seven-day rail and two-column cards; historical rows cannot alter today's gate. Stale selection/chat responses and closed-gallery cleanup have explicit tests; timezone/DST and physical review remain. |
| Chat / Memento streak display | Partial | Not yet tested | Authoritative positive `moment_streak` now appears in the inbox and posted-chat toolbar for chats with at least two accepted members. No local streak computation. Cross-device increments and midnight acceptance remain. |
| Post-Memento chat hierarchy | Partial | Not yet tested | Calendar/banner/thumbnail strip removed after posting; progress and history move to the top-right like Swift. A pending or failed access check hides cached content. Physical iOS/PWA comparison remains. |
| Chat-scoped Memento audience | Equivalent | Not yet tested | iOS and the authoritative `DailyEntryPublishRequest` permit exactly one active chat per Memento. The PWA labels that destination, sends one `chat_id`, and rejects accidental multi-chat payloads before network I/O; contract and browser coverage pass. |
| Reshare an existing Memento | Equivalent | Not yet tested | Gallery Share stages the authoritative entry as a removable thumbnail draft, supports optional text and reply context, and sends through the bounded outbox with one stable request ID. Reload recovery persists only the entry ID and text, never a signed/private image URL; four-project UI, contract, and recovery coverage passes. Physical interruption testing remains. |
| Reply/react from Memento gallery | Equivalent | Not yet tested | Gallery resolves the authoritative chat message before creating a reply or reaction; automation passes. |

## Rich communication

| Journey | Parity | Release | Web behavior / gap |
| --- | --- | --- | --- |
| Persistent chat photos | Equivalent | Not yet tested | Bounded JPEG/Effect preparation, private upload/finalize, stable message request, viewer, and reopen recovery are automated. Physical camera/share testing remains. |
| Persistent chat videos | Partial | Not yet tested | MP4 upload, thumbnail, duration, viewer, and recovery paths exist, but browser codec support varies and web has no safe universal transcode; undecodable input is rejected before upload. |
| View-once photos/videos | Partial | Not yet tested | Photos use authoritative sessions and are automated through both allowed opens; video remains codec/device-dependent. |
| View-once replay rules and receipts | Equivalent | Not yet tested | Session start occurs only after successful reveal, the server owns the two-open allowance, and sender receipts use the authoritative endpoint. Final-origin two-device proof remains. |
| Screenshot detection | Native-only | Not yet tested | Web cannot reliably detect screenshots. It truthfully exposes capture receipts recorded by native clients and can receive their exact Story-capture push. |
| Screen-recording detection | Native-only | Not yet tested | Same deliberate alternative for native-recorded capture receipts; no false browser security claim. |
| Text/media overlays | Equivalent | Not yet tested | Chat and Story overlays round-trip bounded server coordinates, support clamped pointer/touch dragging plus keyboard positioning and Home-to-center, and preserve exact text/position through durable retry. Four-project send, render, and recovery journeys pass; physical touch and screen-reader review remain. |
| Voice messages | Partial | Not yet tested | Inline compatible MP4 recording supports hold/release-to-preview, slide-left cancellation, slide-up locking, measured waveform, custom play/seek, discard/re-record and explicit send. Tap/keyboard toggle and M4A fallback remain. Local audio is bounded to five minutes/4 MB; physical touch, microphone interruption and codec acceptance remain open. |
| Stickers placed on chat photos | Partial | Not yet tested | Native-style cutout/My Stickers actions and a consistent three-column picker with New tile. Up to eight saved stickers support drag, pinch/rotation, removal and keyboard equivalents; transforms are baked into the existing durable JPEG upload. Actual pixel/rotation tests pass; physical multitouch and final-device acceptance remain open. |
| Stickers | Equivalent | Not yet tested | Users can create a reusable sticker from a camera/photo source with either an accessible center cut or a bounded touch/mouse lasso, save through the released transparent-PNG contract, send with the existing idempotent message identity, and remove it from their private library without removing historical messages. Preparation stays memory-only, output is capped at 2 MB/960 px, and an ambiguous create never auto-retries. Four-project create, lasso, send, deletion, transparency, storage, failure, and HTTP-contract checks pass; physical camera/cutout review remains. |
| Photo Effects / Featured filter catalog | Partial | Not yet tested | The active iOS camera ships bundled tracked lenses plus a bounded server-managed Featured catalog; AI creation is explicitly dormant. PWA Chat and Story photo composers provide five offline color/lighting Effects and browser-compatible treatments from at most 16 validated Featured recipes. Memento review intentionally omits the effects form to match the active Swift Memento journey. Results are baked into bounded JPEGs before private, idempotent upload. Physical camera/color review remains. |
| Face/body-tracked live lens artwork and filtered video | Native-only | Not yet tested | iOS reliably uses Vision/Core Image for landmarks, person segmentation, deformation, composited live preview, and filtered video capture. No sufficiently reliable cross-browser primitive exists. The deliberate PWA alternative exposes clearly labeled full-frame photo Effects, never claims tracking, and leaves the unmodified source selectable until upload. |
| Story rail, photo viewing, and view state | Equivalent | Not yet tested | Independently web-gated rail uses signed authoritative media and records a view only after reveal; four-project browser automation passes, while final-origin and physical-device proof remain. |
| Story video viewing | Partial | Not yet tested | The same signed viewer supports controlled playback, but browser/device codec support must be proven and there is no safe universal web transcode. |
| Story viewers, delete, and report | Equivalent | Not yet tested | Owner viewer/delete and non-owner moderation routes use the released contracts; production moderation and two-account smoke remain. |
| Story creation/editor/publishing | Partial | Not yet tested | Photo Effects, codec-compatible MP4 preparation, private upload/finalize, caption, draggable/keyboard-positioned overlay, stable publish IDs, and bounded reopen recovery are implemented. Multi-clip capture remains iOS-only today. |
| Story reply/share | Partial | Not yet tested | Text replies and up-to-10 classmate shares create or reuse authoritative chats with stable request IDs; iOS additionally offers registered-contact sharing for the Story owner, and physical two-account smoke remains. |
| Conversation/inbox search | Equivalent | Not yet tested | Explicit bounded server search opens exact chats/messages; automation passes. |
| Media recovery after refresh/network loss | Equivalent | Not yet tested | User-scoped IndexedDB retains at most 3 uploads/user and 10 globally for 24 hours, attempts at most 4 times, and reuses upload/send IDs. A dual-view Memento record remains bounded to two ≤8 MB JPEGs and hydrates both after reload; Mementos expire at the local day boundary rather than posting on the wrong day. Reopen delivery is automated; physical loss/recovery remains. |
| Voice/video calls | Partial | Not yet tested | Private staging permits initiation from the native-style phone button, with camera escalation inside the call, circular mute/camera/end controls and browser audio-output selection where supported. Existing LiveKit/control contracts remain; stale permission/connect/camera/event results cannot revive an ended call, ambiguous starts retain bounded retry identities. Four-project mocked checks pass; real two-account audio/video, device permissions, Bluetooth, backgrounding and network handoff remain open. Reliable closed-app/lock-screen ringing is native-only; this preview requires Six7 open. |
| Group photo / appearance controls | Equivalent | Not yet tested | Owners can prepare and replace the authoritative group photo. Every member also gets the same five local font choices and six outgoing-bubble colors as iOS, scoped by user and chat, with no server write. Preferences tolerate unavailable storage and are recency-bounded to 100 chats per user and 200 globally; four-project light/dark, accessibility, isolation, reload, invalid-value, and bound checks pass. Physical visual review remains. |

## Notifications and background behavior

| Journey / invariant | Parity | Release | Evidence and remaining gate |
| --- | --- | --- | --- |
| Durable Web Push outbox | Equivalent | Not yet tested | Backend migration/worker tests pass; stored collapse identities now survive direct, shadow, and durable provider delivery. Production worker lag, dead-letter, and throughput observation remain. |
| Chat message push | Equivalent | Not yet tested | Backend fan-out is durable and carries the exact authoritative message target; two-device final-origin proof remains. |
| Reply/reaction push | Equivalent | Not yet tested | Replies follow the chat-message path, reactions target the author, and both carry exact chat/message routes; APNS/Web Push preference and grouping matrices are automated. Final-origin tray proof remains. |
| Memento push | Equivalent | Not yet tested | Durable delivery carries the exact authoritative Memento message target; final-origin notification-tray proof remains. |
| Story capture push | Equivalent | Not yet tested | Native capture receipts now also enter the independent durable Web Push path with per-Story/viewer grouping and an exact `?tab=feed&story=<id>` destination; final-origin proof remains. |
| Incoming-call Web Push | Partial | Not yet tested | With `ENABLE_WEB_CALLS=1`, the call-start transaction writes one durable browser intent per subscription with the authoritative ringing expiry, stable call collapse ID, and exact call route. It does not replace PushKit; final-origin notification/device proof remains. |
| Closed-app incoming call | Native-only | Not yet tested | iOS uses PushKit and CallKit. The deliberate PWA alternative is an expiring visible Web Push that opens the exact call; browsers cannot guarantee immediate execution, full-screen ringing, or background media while the PWA is closed. |
| Vote / TBH / reaction / reveal push | Equivalent | Not yet tested | Transactional producers now add failure-isolated durable browser intents alongside APNS; vote, upvote, reaction, TBH, and reveal IDs route to the authoritative PWA item. Final-origin regression smoke remains. |
| Poll / TBH comment push | Equivalent | Not yet tested | Durable notification intent now carries the authoritative parent plus `comment_id`; cold-start automation resolves the exact authorized comment/reply, opens its bounded thread, highlights it, and removes routing parameters. Final-origin tray proof remains. |
| Question-approval push | Equivalent | Not yet tested | Approval enters the independently failure-isolated durable Web Push path without changing APNS and opens the exact authoritative submission in My Questions, even while Feed voting is locked. Four-project browser contract tests cover routing; final-origin tray proof remains. |
| Play unlock / streak-warning push | Equivalent | Not yet tested | Both use the existing durable browser outbox when enabled and open Play. Scheduled selection now includes users with either eligible iOS tokens or active browser subscriptions, and streak-warning taps record the same authenticated authoritative open receipt as iOS. Backend and four-project adapter coverage pass; final-origin tray proof remains. |
| Memento streak-warning push | Equivalent | Not yet tested | Scheduled selection includes web-only subscribers, and the producer adds a separately failure-isolated durable Web Push intent with the same daily fence, collapse identity, midnight expiry, and Chats destination. Final-origin delivery remains. |
| Camera-filter-ready push | Partial | Not yet tested | Durable Web Push opens Chats, matching iOS's top-level destination. It does not claim an exact editor for the dormant AI-creation flow; compatible approved Featured treatments appear through the bounded photo Effect picker on its next authoritative catalog read. Final-origin tray proof remains. |
| Feedback-response push | Equivalent | Not yet tested | Admin-created responses enter the independently failure-isolated Web Push path and open the exact bounded feedback thread after cold sign-in. Four-project adapter and final-origin tray proof remain. |
| Comment-moderation push | Equivalent | Not yet tested | The PWA reads the same pending notice/restriction contract, presents and acknowledges the notice, and disables creation while the authoritative restriction is active. Final-origin delivery and moderation-queue smoke remain. |
| Aura / targeted-boost lifecycle push | Equivalent | Not yet tested | Ordinary and admin-created events reach web-only targets and now open a refreshed authoritative surface: gifted aura and ended boosts highlight Profile balance/status, a successful targeted boost opens the exact still-authorized target profile, and a secret-admirer boost opens Play without exposing the admirer ID in browser history. Backend URL-contract and four-project cold-start routing tests pass; final-origin tray proof remains. |
| Admin / broad engagement push | Partial | Not yet tested | Streak Guardian engagement blasts and other broad campaigns are still selected from iOS token ownership. Web-only subscribers are not yet included in those campaigns, so they must not be claimed as PWA parity. |
| Silent inbox invalidation | Native-only | Not yet tested | iOS can receive a content-available background invalidation. The PWA deliberately avoids a misleading visible notification and repairs from the authoritative inbox when foregrounded. |
| Notification grouping | Equivalent | Not yet tested | The service worker honors server tags, and durable collapse identities now become stable browser tags instead of being discarded; Android notification-tray validation remains. |
| Notification preferences | Equivalent | Not yet tested | Global browser subscription plus `all`, `daily_only`, and `muted` chat levels cover the meaningful iOS controls. Event-type routing is audited separately above; physical browser-permission and tray checks remain. |
| Badge behavior | Partial | Not yet tested | In-app chat badges and progressive `setAppBadge`/`clearAppBadge` updates are automated; installed-app support varies and notification-tray/device validation remains. |
| Safe notification URLs | Equivalent | Not yet tested | Service worker accepts only same-origin `/app/` destinations. |
| Private media in service-worker cache | Equivalent | Not yet tested | Cache Storage is an explicit app-shell allowlist with no runtime writes; `/api/` and the 552 KB lazy LiveKit bundle are excluded. Build and browser inspection pass; final-origin verification remains. |
| Background text send while tab is closed | Partial | Not yet tested | Send resumes on the next foreground Chats open; the PWA does not claim guaranteed closed-tab execution. |
| Background binary upload while tab is closed | Native-only | Not yet tested | Browsers do not guarantee long-running closed-tab upload. Deliberate alternative: persist a bounded local payload and resume idempotently on the next Chats open; automated reopen delivery passes. |
| Retry/storage growth bounds | Equivalent | Not yet tested | Text/media outbox caps, expiry, batch sizes, attempt ceilings, and max five-minute backoff are automated. |
| APNS isolation | Equivalent | Not yet tested | Web Push has a separate durable outbox/worker; production throughput comparison remains. |
| SMS queue isolation | Equivalent | Not yet tested | PWA code does not write SMS jobs; production queue-depth comparison remains. |

## Native-quality experience

| Capability | Parity | Release | Evidence and remaining gate |
| --- | --- | --- | --- |
| Cold startup / route splitting | Equivalent | Not yet tested | Lab DCL improved from 5.65 s to 1.93 s; final-origin RUM p75 is required. |
| Stable keyed feed/chat rows | Equivalent | Not yet tested | Runtime/performance checks enforce identity-preserving reconciliation; overflow-safe bottom alignment prevents long chats from rendering behind the Memento rail. |
| Long-list DOM bounds | Equivalent | Not yet tested | Automatic bidirectional history uses a rolling 500-message buffer and at most 120 rendered messages. A 750-message traversal passes in all four browser projects; appends, prepends and delayed row growth preserve the visible pixel. Accessible keyboard fallback and a Latest shortcut remain. Physical low-memory long-scroll is still a release gate. |
| Responsive touch interactions | Partial | Not yet tested | Pixel emulation passes but is not evidence of native feel. Matched iOS/PWA physical touch, scrolling, transitions and low/midrange Android checks remain. |
| Keyboard-safe layouts | Partial | Not yet tested | Visual Viewport handling exists; Samsung Keyboard, Gboard, and iPhone PWA checks remain. |
| Camera/composer polish | Partial | Not yet tested | Sequential front/rear Memento capture and swapping, single-view fallback, preview, bounded offline/Featured photo Effects, compression, progress, compatible live MP4 voice recording with M4A fallback, photo/video selection, view-once, overlay, reply, and reactions work; physical camera/microphone/keyboard and richer editing remain. |
| Accessibility semantics/focus | Partial | Not yet tested | Labels, live regions, reduced motion, and touch targets exist; screen-reader and contrast audit remain. |
| Offline shell/installability | Equivalent | Not yet tested | Manifest/service-worker shell tests pass; installed physical-device update/reopen remains. |
| Offline private-data isolation | Equivalent | Not yet tested | No authenticated API/media response enters Cache Storage; scoped snapshots/outbox are cleared at account exit. |
| Predictable app updates | Equivalent | Not yet tested | Telemetry/cache versions remain synchronized. A private-origin Chromium soak holds v66 active until the user accepts the waiting v67 worker, proves matching HTML/JavaScript generations, one-cache activation, offline relaunch, and pending-send preservation, then rolls back to v66 and forward to v67 again. Physical installed-PWA update/backgrounding remains a release gate. |
| Strict CSP runtime behavior | Equivalent | Not yet tested | Response and meta policies keep `style-src 'self'` without `unsafe-inline`; bounded same-origin CSSOM rules cover dynamic progress, overlays, viewport, crop, and drag state in all four lab projects. Final-origin header verification remains. |
| Dark Mode | Partial | Not yet tested | Profile now offers persistent System/Light/Dark selection, including browser chrome and all lazy feature styles. Fixed white-on-pale profile/Feed/Play surfaces, dark secondary text, peach action contrast and school symbols. Regression tests measure sampled text pairs at 4.5:1 or better; exhaustive screen/state/text-size and physical accessibility acceptance remain. |
| Haptics | Partial | Not yet tested | Android tap and success feedback share bounded, throttled vibration with persistent opt-out and a Test vibration control. Unsupported/denied browsers degrade safely. Physical feedback depends on browser/device settings; native haptic fidelity is not promised. |
| Contact picking | Native-only | Not yet tested | Web alternative is the user-gesture Contact Picker with explicit selection only. |
| Native share sheets | Native-only | Not yet tested | Web Share API with clipboard fallback. |
| StoreKit purchase | Native-only | Not yet tested | Existing entitlements are readable; no unreviewed web billing substitute. |
| Debug/admin screens | Native-only | Production-ready | Deliberately excluded from the consumer PWA. |

## Remaining established Six7 journeys

| Product area | Parity | Release | Candidate scope |
| --- | --- | --- | --- |
| Existing-passkey sign-in / related origin | Equivalent | Not yet tested | Automated adapter coverage; real iOS-created passkey at `validapp.lol` required. |
| SMS-verified web signup | Equivalent | Not yet tested | Current adapter requires Turnstile-backed request and confirmation; tests were corrected to the released contract. |
| Onboarding/profile/classmates | Equivalent | Not yet tested | Candidate regression suite and physical responsive pass remain. |
| Personal/School feed and reactions | Equivalent | Not yet tested | Existing automated journeys; production canary remains. |
| Play, skips, nomination, question submission | Equivalent | Not yet tested | Server-configured costs/limits and idempotency covered; production canary remains. |
| School-question history, results, withdrawal, and deactivation | Equivalent | Not yet tested | The bounded 100-row My Questions view uses the released GET/DELETE contracts, server-owned result thresholds, and exact approval target. Four-project browser automation covers published results, deactivation with poll preservation, and pending withdrawal/refund; final-origin and moderation smoke remain. |
| TBH and Anonymous Inbox | Equivalent | Not yet tested | Existing automation; exact Web Push routes remain in notification gate. |
| Feedback submission, history, and team responses | Equivalent | Not yet tested | The PWA uses the existing authenticated history contract, renders at most 20 feedback threads and five responses each, and opens an exact response target without persistent private caching. Final-origin notification proof remains. |
| Poll and TBH comment threads | Equivalent | Not yet tested | Separately gated web threads use the released named-comment contracts for bounded root/reply pagination, stable-ID creation/retry, reactions and named reactors, author/subject deletion, reporting, moderation notices/restrictions, count repair, and exact comment/reply resolution. Focused browser/adapter journeys pass across Pixel-class Chromium, desktop Chromium, Firefox, and WebKit; final-origin two-account and moderation-queue proof remain. |
| Moderation/blocking | Equivalent | Not yet tested | Chat/report/block, Ask Me safety, and poll/TBH comment report/delete/notice/restriction journeys use authoritative endpoints. Production moderation-queue and cross-client smoke remain. |
| Account deletion and cancellation | Equivalent | Not yet tested | Backend remains authoritative; PWA erases pending chat text and private media for that user on deletion request or logout. |

## Device and evidence ledger

Current candidate evidence: `npm run build`, UI runtime checks, and performance
budgets pass. The candidate's **776-case** lab matrix contains **769 passing
tests and 7 intentional project-capability skips** across Pixel 7 Chromium,
Desktop Chrome, Desktop Firefox, and Desktop WebKit. Every hosted project runs
each spec file in its own deterministic fresh-browser process with retries
disabled. This bounds browser-process lifetime after reproducible headless GPU
crashes in otherwise passing monolithic Chromium runs. Every applicable WebKit
case also passes without retries with the same isolation; two monolithic local
macOS WebKit runs exhausted the browser worker after roughly 70 isolated
contexts before app code ran, so the fresh hosted jobs remain the authoritative
exact-commit gate. The preceding v59 feature commit's
[hosted run 34003091283](https://github.com/jasonwonton/validapp-landing-page/actions/runs/34003091283)
passed static release checks and all four isolated browser jobs. The
non-Chromium projects block service workers because
[Playwright supports service workers only in Chromium-based browsers](https://playwright.dev/docs/service-workers);
Chromium continues to cover install, offline-shell, cache-isolation, update, and
push-worker behavior. A branded Google Chrome smoke against the production-style
local origin also passed install affordance, demo sign-in, Chats/Memento
navigation and history, unlocked text send, exact chat URL, and cold
reload/sign-in restoration. Branded Safari on macOS passed the same
production-style local origin for demo sign-in, Chats list and DM navigation,
an unlocked text send, exact-chat cold reload/sign-in restoration, Memento
viewing, and prior-day Memento history. The
header-emitting production-origin adapter passes **3 static-origin contract
tests**. The unbound DigitalOcean staging service is active at
`https://validapp-web-staging-luibq.ondigitalocean.app`; its real edge/browser
suite passes **14 tests with 2 intentional non-Chromium service-worker skips**.
That run verifies the emitted CSP and device policies, MIME and cache behavior,
write/API/traversal rejection, signed-out boot, install metadata, service-worker
registration, and the absence of API/CDN responses from Cache Storage. The
same staging service completed a bounded 200-request, concurrency-10 load smoke
with 0 failures (13.62 requests/second, 687 ms median and 1.151 s p95 response
time from the available East Coast test host). Five cold Chromium contexts
measured median 154 ms TTFB, 400 ms first-contentful paint, and 729 ms load.
A real App Platform rollback to the preceding successful deployment preserved
the hardened edge response, and the subsequent revert restored the exact
reviewed head to `ACTIVE` with no pinned deployment; the full 14-check staging
suite passed again after restoration. These are dated baselines, not capacity
limits. The
scoped backend chat/Memento/Story/Web Push/config safety run is **273 passed, 0
failed**; the latest current-tree affected notification/comment/lifecycle/call/
config run is **316 passed, 0 failed**. These are lab results, not production or
physical-device approval. The v67 candidate additionally proves that an
installed Chromium shell can cold-reload offline and open the previously
unvisited Chats/media-overlay route entirely from the bounded static cache and
that photo Effects are locally baked into the bounded JPEG before durable retry.
It also rejects an invalid multi-chat Memento audience before network I/O while
the composer visibly scopes each publish to the active chat. Sequential rear and
front sources produce two swappable 1080×1440 composites; contract automation
proves both upload before one finalize/publish, and reload coverage proves the
bounded private outbox hydrates the secondary JPEG.
Existing Mementos now enter the same draft-first composer model as iOS: the
thumbnail is removable, text and reply context are optional, and the eventual
message persists the authoritative entry ID plus one stable request ID across
reload. Signed/private preview URLs remain memory-only.
Chat appearance now matches iOS's device-local privacy model: five fonts and six
light/dark outgoing colors apply immediately, persist only under the signed-in
user plus chat key, never call the backend, and retain at most 100 chats per user
and 200 across the browser profile.
Reusable sticker creation now uses the released server library directly: the
browser produces a transparent, outlined PNG from an accessible center cut or
bounded manual lasso, holds source and output only in memory, never retries an
ambiguous create, sends the confirmed server ID through the existing idempotent
chat path, and preserves old messages when a saved sticker is removed.
Long conversations use a rolling 500-message buffer while rendering at most
120 message nodes. Scrolling automatically fetches/evicts older or newer pages,
preserving visible pixels rather than recentering a message. List-position metadata
describes the loaded buffer (not a fabricated total for the entire server history).
Replies and exact links to loaded targets still materialize without DOM growth.
Four-project automation traverses both ends of a 750-message history; see
[the scrolling audit](docs/archive/CHAT_SCROLLING_2026-09-07.md) for limitations and release evidence.
The update lifecycle now runs against a private ephemeral production-style
origin rather than a mocked registration. Chromium keeps v66 active while v67
waits, shows the user-controlled update action, activates exactly one complete
HTML/JavaScript/cache generation, relaunches that generation offline, preserves
a real IndexedDB pending send, rolls back to v66, and rolls forward to v67 a
second time. Firefox and WebKit are intentional capability skips at this
automation boundary; their branded/installed update behavior remains manual.

The packaged v67 shell contains 39 static entries with a 666,940-byte estimated
transfer, including 17,516 bytes of fonts and 358,622 bytes of artwork; all
remain inside the enforced startup and cache budgets.

| Target | State | Required before release |
| --- | --- | --- |
| Pixel 7 Chromium emulation | Automated | Passing Chats/Mementos, Stories, voice-recording fallback, contract, outbox, dark-mode, update/rollback, adapter, runtime, and performance suites. Emulation is not a physical-device substitute. |
| Desktop Chrome | Automated + branded smoke | Full hosted suite passes with Chromium service-worker and repeat update/rollback coverage. Branded Chrome on macOS passes the production-style local-origin smoke; final-origin notification and passkey behavior remain open. |
| Desktop Firefox | Automated | Full application suite passing with service workers blocked at the Playwright boundary; real Firefox notification/install behavior remains a hands-on gate. |
| Desktop WebKit engine | Automated | Full application suite passing with service workers blocked. This is neither branded Safari nor an installed iPhone PWA, so Safari service-worker, push, media, and install behavior remain open. |
| Desktop Safari | Branded local smoke | Production-style local-origin demo sign-in, Chats list, direct conversation, text send, exact-chat reload/sign-in restore, Memento viewer, and prior-day history pass in branded Safari on macOS. Final-origin service worker, push, passkey, media permissions, and install behavior remain open. |
| Unbound DigitalOcean staging origin | Automated edge + rollback smoke | The deployed header-emitting service passes 14/14 applicable checks across Pixel-class Chromium, desktop Chromium, Firefox, and WebKit; Firefox/WebKit service-worker checks are intentionally skipped. A bounded load smoke had 0 failures, cold-browser startup medians are recorded above, and rollback/revert restored the reviewed head cleanly. Authenticated and passkey journeys require the private final origin. |
| Desktop Edge | Not yet tested | Edge is not installed on the available macOS test host; final-origin smoke, notifications, keyboard/accessibility, and degraded alternatives remain. |
| Physical Pixel | Not yet tested | Install, camera, push, offline/reopen, keyboard, long scroll, update, two-account realtime. |
| Physical Samsung | Not yet tested | Repeat with Samsung Internet and Chrome plus Samsung Keyboard and aggressive backgrounding. |
| iPhone installed PWA | Not yet tested | Safari install, camera, keyboard/safe areas, push, exact links, passkey, update. |
| Final `https://validapp.lol/app/` origin | Blocked | Current deployment fails the response-CSP framing gate; candidate headers, push subscription, and exact links still require private final-origin testing. |
| Current App Store iOS binary | Not yet tested | Full smoke against the candidate backend before any production web flag changes. |

## Release decision

### Private production-account preview (September 6)

The independent `https://staging.validapp.lol` service now offers a private
invitation-gated preview backed by the existing production API. See
[STAGING_PROD_ACCOUNT.md](STAGING_PROD_ACCOUNT.md) for access, limits,
authentication configuration, real-data warnings and reversal instructions.
This is not a public release or a physical-device sign-off. Chats and Mementos
are the private cohort; Stories, calls and comments remain disabled there.

Seven gateway tests cover private access, exact host/origin restrictions,
HttpOnly session-cookie isolation, response-header preservation, config gates,
stream cancellation, bounded chunked uploads, 64-connection cap/recovery and
non-retry of ambiguous writes. Three static-origin tests, the UI-runtime suite
and startup/cache budgets pass. The live HTTPS preview passes signed-out
desktop/mobile layout checks and a Chromium related-origin passkey ceremony
using a synthetic local credential; that assertion is never submitted to
production. Real-account sign-in and the four physical-device journeys remain
user acceptance gates. No parity row is promoted to Production-ready by this
staging deployment.

### Public release

**Current decision: NO-GO for public exposure.** The core Chats/Mementos, photo communication, compatible voice recording, Story, and open-app call implementation is a credible staging candidate, but physical-device, final-origin, SSE failure, notification destination, codec-dependent video, photo-Effect color review, multi-clip Story/contact sharing, and real two-account LiveKit gates are still open. Face/body-tracked lenses are intentionally classified Native-only with the labeled photo-Effect alternative above.

The read-only production preflight currently passes the manifest/service worker,
related-origin passkey, and API/CORS checks, but fails the app-shell security
header gate because the public `/app/` response does not include a CSP with
`frame-ancestors 'none'`. The live DigitalOcean static component exposes
`_headers` as a file instead of applying it. The candidate `npm start` origin
now emits those policies in the real DigitalOcean edge and passes both the
three local static-origin contracts and the 14-check deployed-origin suite, but
the production component has not been switched; keep the public gate closed.

Safe rollout order:

1. Deploy the additive backend/config changes with `ENABLE_WEB_CHATS=0`, `ENABLE_WEB_MEMENTOS=0`, `ENABLE_WEB_STORIES=0`, `ENABLE_WEB_CALLS=0`, and `ENABLE_WEB_COMMENTS=0`; leave APNS and SMS workers unchanged.
2. Smoke-test the current App Store binary and observe API, APNS, SMS, PostgreSQL, Redis, and Web Push outbox baselines.
3. Deploy the static PWA privately at the final origin and run the automated, physical-device, two-account, offline, push, and update matrices.
4. Enable `ENABLE_WEB_CHATS=1` for the private cohort. Keep Mementos dark until capture/upload/reciprocity checks pass.
5. Enable `ENABLE_WEB_MEMENTOS=1`, `ENABLE_WEB_STORIES=1`, `ENABLE_WEB_CALLS=1`, and `ENABLE_WEB_COMMENTS=1` independently after their capture/media/LiveKit/comment gates pass, then expand cohort only while error, duplicate, reconnect, queue, storage, and latency thresholds remain healthy.
6. Roll back presentation immediately by setting the relevant web flag to `0`. Leave additive migrations applied and let durable outboxes drain; do not disable APNS or SMS processing.

See [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) for commands and rollback order and [WEBAPP_TESTING.md](WEBAPP_TESTING.md) for the physical-device script.
