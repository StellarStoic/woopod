# woopod public website

The Android guide lives at [woopod.com/docs/](https://woopod.com/docs/). Update feature entries and icons in `docs/index.html`. Search and navigation use `docs/guide.js`.

Static, buildless project homepage and current-feature documentation for GitHub Pages. The homepage makes no external font, analytics, advertising, image or JavaScript request. Player pages load the selected publisher’s audio/artwork and request feed metadata from the same-origin resolver.

Android 0.17.3 adds a Subscribe/Subscribed row in the Player menu and a Subscribe/Unsubscribe action in the Playlist hold menu. Older queued episodes can recover their publisher feed when subscribing. New subscriptions appear at the top of Library as soon as they are saved. Unsubscribe asks for confirmation and keeps the playback queue.

Android 0.18.0 expands comments to 99% of the safe screen area, adds Comments to podcast pages, and uses pull-down feed refresh there. Public authors show verified profile records; profile/note references open in-app previews. A shared renderer handles clickable public references and HTTP/HTTPS links across the app, retaining HTML anchor destinations in descriptions. These Android changes do not change the local website player's rendering behavior.

Android 0.18.1 applies the same 99% reading window to Episode details, with full-width show notes and chapters plus a back-to-top control.

Android 0.18.2 adds Skip silence directly below playback speed in the Player menu, sharing the saved You → Audio setting.

Android 0.18.3 separates progress-bar gestures: drag the position dot without holding, tap to seek on release, or swipe elsewhere on the track to change pages. Cancelled gestures do not seek.

Android 0.19.0 opens Library from small local podcast headers and accurate counts, with episode archives loading in the background. Opening a podcast loads its own list directly. Header-only metadata saves retain stored episodes.

Android 0.19.1 lets the listener tap the podcast name under Now playing to open its Library page. For a show outside Library, it opens the existing feed preview without subscribing automatically.

Android 0.19.2 scrolls long podcast names in Player using the existing Title scroll speed setting; 0 disables movement and the name remains tappable.

## Preview locally

From this directory:

```sh
python3 -m http.server 8080
```

Open `http://localhost:8080/`.

## Publish with GitHub Pages

Use this directory as the root of a **separate public repository**. In GitHub, open **Settings → Pages**, select **Deploy from a branch**, choose the default branch and `/ (root)`. The `.nojekyll` file prevents Jekyll processing.

Do not copy Android source, private build inputs, signing material, device logs or internal development documents into the public website repository. Copy only explicitly approved screenshots, release APK links, public documentation and brand assets.

## Content status

The page distinguishes **Available**, **Partial**, and **Roadmap** capabilities. Update those labels alongside public app releases. The current page describes the Android `0.17.0-preview` implementation and its recorded roadmap; it does not provide an APK download or claim a production release.

## Files

- `index.html` — semantic page content, documentation and inline SVG icon sprite
- `styles.css` — responsive presentation and reduced-motion behavior
- `app.js` — parallax, reveal, navigation, documentation search, color and font demos
- `assets/` — supplied woopod brand images
- `manifest.webmanifest`, favicon files and `.nojekyll` — browser/GitHub Pages metadata

## Local player preview (unpublished)

From the Android workspace root, run:

```sh
python3 tools/web-preview/serve.py --port 8765
```

Then open:

- `http://localhost:8765/c/?demo=1` — 15–45 second clip of an original sound sample
- `http://localhost:8765/p/?demo=1` — the complete 90-second sound sample

`c/index.html` and `p/index.html` share `player/` assets. No account, relay connection, analytics or publication occurs on playback. Ordinary clip comments are public text decoded from the link; they are not automatically Nostr events. The preview sample is original synthesized audio, not a recording of a real podcast.

Transcript highlight links use the Woopod extension `h=<base64url UTF-8 highlight>` alongside the existing `c=<base64url UTF-8 optional comment>` and `s`/`e` clip bounds. Both text fields retain the 280-code-point/1,024-byte limit and are rendered as text nodes, never HTML. Android publishes the selected quote as a NIP-84 `kind:9802` event, repeats the optional note in the standard `comment` tag, references the clip URL as the `r` source, and adds `start`/`end` tags in decimal seconds as a Woopod interoperability convention. Opening the link only plays and renders it; it never signs or publishes anything.

When an episode publishes a Podcasting 2.0 `<podcast:transcript>` tag, clip and full-episode players show the same transcript document icon used by Android. The same-origin `/api/v1/transcript` resolver accepts VTT, SRT, Podcasting 2.0 JSON, plain text and HTML under the existing HTTPS, redirect, timeout and 8 MB limits, then returns plain-text segments. A highlight clip opens this transcript automatically, scrolls to each selected excerpt and marks it with the site accent while keeping the surrounding transcript high-contrast. Timed rows can seek playback; ordinary clips and full episodes open the same reader from the transcript button. A static-site push publishes the interface, but `server/transcript.mjs` and the new resolver route also require the `woopod-share` Worker to be rebuilt and deployed by Glavca.

Player pages open from their shared URL; there is no URL-entry form. Public show, episode, clip and radio links use `https://play.woopod.com`, keeping the Android-app presentation at `https://woopod.com`. For local testing of an app link, replace `https://play.woopod.com/c` with `http://localhost:8765/c/`, retaining its query. Direct public HTTPS audio links use `/p/?audio=<encoded audio URL>` without the resolver. Both players expose playback speed as a visible slider and adapt their layout to the viewport without page scrolling. Long clip notes get their own thin scrollbar only when needed, with a readable minimum 16 px font. The local server binds loopback, validates public HTTPS destinations and redirects, supports RSS/Atom/XML-base and byte-range sample playback, and limits feed fetches to 8 MB. It is a development adapter, not a deployable backend or archive snapshot store.

Each browser player identifies itself as a compact Woopod companion player and directs listeners to install the Android app for the full Woopod experience.

The homepage presents Woopod as an Android podcast app first. Browser playback is described only as a lightweight companion/fallback for shared podcast, episode and clip links. Documentation cards with more than 69 words show an exact 69-word preview behind an accessible “Show full details” control; documentation search expands matching cards so the matched content remains visible.

The static site can play direct audio without an API, provided the publisher and browser support it. Feed-based links require a same-origin `api/v1/clip` resolver. GitHub Pages cannot provide that resolver by itself. Android emits full-episode `/p/` links, including a direct-audio fallback when publisher identity is unavailable. Moving the production player to `play.woopod.com` requires the Cloudflare routes and same-origin player APIs described below; a source push alone does not activate the subdomain.

The user approved publishing the website. Future changes must preserve changes made by other agents.

Public conversation code uses bundled signature verification, public relay reads and explicit browser-signer approval. See workspace docs/PUBLIC-SOCIAL.md and docs/APP-WEB-PUBLIC-SOCIAL-HANDOFF.md for protocol, local admission and production requirements. Rebuild the bundle with `npm ci --prefix tools/web-social --ignore-scripts` and `npm run --prefix tools/web-social build` from the Android workspace; no build is required to serve the generated static files.

The Player support button defaults to V4V; You → Appearance offers Bitcoin, major currency symbols, a piggy bank and a coin. The choice is included in backups. The large support window visually separates payment-service links, other URLs and crypto destinations without group headings, preserving publisher labels and routing information.

Android 0.19.4 places buffering feedback in the Player timeline’s space and restores the seek bar when buffering ends.

Android 0.19.5 highlights the entire selected bottom-menu item with a rectangular theme-colored background.

Android 0.19.6 lets listeners choose Library, Playlist, Player, Discover or You as the default startup menu in You → Settings. It follows destination names when the bottom menus are reordered.

The browser player does not need Google services, Google Play or an installed app. A missing feed or unavailable resolver produces a readable error with a retry and an original-feed link.

Podcast pages use `/show?f=<encoded HTTPS feed>` and the same-origin `/api/v1/show` resolver; see the workspace `docs/WEB-PLAYER.md` for the required API response and production handoff.

The source supports paginated podcast episode lists (`offset`, `total`, `nextOffset`), accepts publisher feeds up to 24 MB and rejects larger feeds rather than returning a partial catalog, and supplies podcast-page social cards. The `woopod-share` Worker must serve `play.woopod.com/p*`, `/c*`, `/show*`, `/r*` and the player-facing `/api/v1/clip`, `/show` and `/transcript` routes. App discovery and ICY endpoints remain on `woopod.com/api/*`. A GitHub push only publishes static assets; server changes need the Worker rebundled and redeployed.

## Android App Links

`play.woopod.com` opens links inside the app only when the host vouches for the app: Android fetches
`https://play.woopod.com/.well-known/assetlinks.json` and compares the certificate the installed APK is
signed with against the fingerprints listed there. The manifest declares `play.woopod.com` with
`android:autoVerify="true"` for `/show`, `/p` and `/c`.

The published file names the package **`dev.woopod`** and one fingerprint: the **debug** signing
certificate, so a locally built test APK verifies today.

    # regenerate after any change (normalises the fingerprint and writes the file)
    python3 woopod_assetlinks.py emit --package dev.woopod --sha256 <SHA-256> --out .well-known/assetlinks.json
    # then prove the live address the way Android reads it: 200, no redirect, application/json, values present
    python3 woopod_assetlinks.py verify --package dev.woopod --sha256 <SHA-256>

**When the release key exists**, replace the debug fingerprint rather than adding to it: Play re-signs
uploads, so the fingerprint that matters is the *app signing key* certificate from Play Console →
App integrity. Keep the debug fingerprint only while debug builds are being tested, and remove it
before release — a published association is a statement that any APK signed with that certificate is
woopod. `adb shell pm verify-app-links --re-verify dev.woopod` re-checks on the device, and
`adb shell pm get-app-links dev.woopod` reports the state.

Chapter-created clips may carry `ct`, a base64url UTF-8 chapter title (280 code points / 1024 bytes). The player displays it directly below the episode title as `Chapter: Title`, independently of the optional comment. It is rendered as text, never HTML.

Web player readability: essential player text uses larger sizes; episode descriptions open from the info icon and show descriptions from About this podcast. Description dialogs preserve paragraph breaks and render publisher text safely without executable HTML. Made for listening links to https://woopod.com/ on episode, clip and radio players.

Player options: Description, Transcript (when available), and Comments appear as labelled actions in the three-dot menu with Gentleface line-round icons (MIT). Volume uses the device/browser controls.

Chapters: compact labelled player-menu entry opens publisher JSON chapters, with seekable timestamps inside the current playback bounds. Requires the updated Worker (`server/api.mjs`, `server/resolver.mjs`, new `server/chapters.mjs`) to expose `hasChapters` and GET `/api/v1/chapters` with the same `f` + `eg|ea|eu` locator. Glavca must rebuild/redeploy the Worker; pushing static pages alone does not deploy this API. Existing public-destination validation, 2 MB cap and timeouts apply.

Cached-page compatibility: optional chapter labels and menu controls must never block audio initialization when edge-cached share HTML predates the current player script. The player inserts a missing shared-chapter label when needed and guards optional controls.

Favourites use the exact Android broken-heart vector and bundled Gentleface `heart-beat-filled` 2.4-second SMIL animation. Reduced-motion preferences show a static filled heart. Browser favourites remain device-local.

Clips continue playing when switching tabs or apps; Woopod does not pause on visibility changes or reject background Play. Clip endpoint timers and media-event boundary checks remain active. Browser/OS background restrictions can still affect playback.

Selecting Transcript replaces the cover area with an inline scrollable transcript while retaining transport controls. The current timed segment uses the accent colour and follows in the centre; timestamps seek playback. Close restores the cover. Untimed transcripts remain readable without invented sync.

## Web comment accounts and deployment

Comments remain readable without an account. Sign-in supports NIP-07 extensions, Amber/NIP-55 via explicit clipboard-return flow, NIP-46 connection QR display, camera scanning of bunker QR codes where BarcodeDetector exists, pasted bunker connections, and nsec import. Local private keys stay in tab memory only; refresh requires signing in again. Account creation requires saving the nsec, then explicitly publishes a kind-0 name/profile after admission. No real-account test posts are permitted. Browser/OS signer handoffs and cameras need device verification.

Rebuild accounts with `npm ci --prefix tools/accounts --ignore-scripts` then `npm run --prefix tools/accounts build`. Dependencies are pinned and vendored into player/account.mjs; runtime does not load a CDN. Gentleface license remains in LICENSE-gentleface.txt; bundled dependencies use their upstream licenses (nostr-tools/noble/scure: MIT; qrcode: MIT).

**Glavca deployment required:** rebuild the Worker including server/admission.mjs. Configure WOOPOD_APP_KEY_PEM as a Worker secret containing the existing trusted P-256 app-admission key in PKCS#8 PEM format (BEGIN PRIVATE KEY). The endpoint derives/checks the established public fingerprint before signing. Do not copy the secret into Git or frontend assets. POST /api/v1/admission accepts {pubkey,created_at,kind:0|1,tags,content}, returns {tag:["woopod",rawP256SignatureHex]}, is same-origin only, no-store, bounded to 12 KB request/8 KB content, and refuses pre-existing admission tags. Existing edge abuse/rate controls should cover this route. Browser posts now fail visibly when admission is missing instead of silently bypassing Woopod. Receipt of a relay acknowledgement does not guarantee visibility in Fountain. Logged-out reading still queries Fountain, nos.lol and Woopod and deduplicates verified events.

QR connection feedback: start the relay listener before showing the code, request get_public_key explicitly, surface signer auth_url approvals as HTTPS links, and bound handshake/identity waits to 120/30 seconds. Identity approval is separate from signing a comment; reconnect is offered through a visible error instead of waiting indefinitely.

Web account creation previews a randomly seeded DiceBear 10.x Stack 256px PNG and publishes that same URL as the profile picture, matching Android. No secret key is used as the avatar seed.

QR signer transport uses nos.lol and relay.primal.net for redundancy after relay.nsec.app failed read-only connection checks. Subscription closure errors show a friendly reconnect instruction. No handshake test posts are published.

Comment scope follows the current page automatically: Clip comments on /c, Episode comments on /p, Podcast comments on /show. No scope dropdown is shown. Show pages reuse the same comments/account modal and feed identity.

The companion-app invitation is emphasized below playback controls; “Woopod Android app” uses href="#" as the download-link placeholder until a release URL is available. Redundant “nothing is posted” playback notes are removed.

Comment display uses a near-full-screen modal and a single scroll area. Redundant trailing raw audio/Fountain source URLs are removed only from rendered text, never from signed events. Kind-1 boostagrams with signed amount tags are labelled as reported boosts; associated kind-9735 zap receipts are fetched asynchronously, with signature/request/amount checks. Amounts are relay-reported data, not independent proof of payment settlement. Receipt references are hidden once resolved. Receipt lookups cover the latest 100 loaded comments and 100 referenced receipts. Rebuild player/boosts.mjs with npm run --prefix tools/accounts build:boosts. The social verifier now permits kinds 9734/9735; preserve that allowlist when rebuilding social.mjs.

Comment authors load signature-verified kind-0 profiles from purplepag.es, Woopod and nos.lol. The newest returned profile supplies HTTPS avatar/name, then claimed NIP-05, then abbreviated key. NIP-05 is a display fallback, not a verified identity badge. Bounded author batches/cache keep profile reads separate from the initial comment list. New profiles are published to purplepag.es; lack of relay acknowledgement is now surfaced. Private key sign-in is a normal option; loss guidance clarifies that a new profile can still be created.

## Passkey-protected local accounts

Created/imported accounts can opt into Protect and remember this profile with a passkey. WebAuthn PRF (user verification required) feeds HKDF-SHA256/AES-256-GCM; localStorage stores only version, rpId, credential ID, public key, random salt/IV and ciphertext. Version/origin/credential/public key are authenticated as AAD. No plaintext secret, passkey PRF output or encryption key is stored or sent to the server. Unsupported PRF fails explicitly, without a plaintext fallback. Unlocked account keys remain in tab memory until sign-out/reload. Sign out preserves the encrypted vault; Forget saved passkey account clears it and signs out, but OS/password-manager passkeys are managed there separately.

This is same-browser persistence on play.woopod.com, not cloud recovery or cross-device vault synchronization. Clearing site data removes the encrypted copy even if the passkey syncs. Keep the nsec recovery key; external signers still work. Account-creation profile publication is unchanged and remains explicit. Browser-native passkey enrollment/unlock needs hardware testing. Automated tests mock WebAuthn and exercise actual encryption/decryption, cancellation, unsupported PRF and tamper rejection. No Worker deployment is required for this local vault.

Signed-out comment browsing hides the composer, post/retry controls and reply actions, leaving public comments and Sign in to comment. Retry is shown only for a saved event belonging to the connected account. The composer is hidden in initial HTML to avoid a signed-out flash.

Descriptions are no longer truncated at 400/600/1200 characters in the Podcast Index and web-player APIs. Full available descriptions and rich descriptionHtml are returned, within the existing feed/provider fetch byte bounds. RSS items prefer the fullest available content:encoded/description/summary/content variant. The modal reconstructs allowed formatting (paragraphs, lists, headings, emphasis, links, code and tables); publisher scripts/embedded controls/attributes are not inserted. Long copy scrolls inside the modal below its heading. Glavca must redeploy the Worker from this revision so the full descriptions reach the browser; static deployment alone cannot recover text already cut by an older API.

Mobile player layout (≤720px) stacks podcast/episode/chapter headings, cover or inline transcript, playback controls and secondary details vertically. The cover uses the remaining viewport space; long headings can scroll without hiding the artwork. Desktop retains its two-column layout.

On mobile player pages the header has two rows: logo and Made for listening above History and Favourites. Desktop navigation stays on one row.

Player control hover titles identify restart, rewind 15 seconds, forward 30 seconds, playback speed, and current play/pause/replay and favourite states. Accessible labels stay synchronized.

Android 0.22.130: Playlist unsubscribe offers ordinary Unsubscribe or a second-confirmed Unsubscribe & delete. The latter cancels downloads, permanently removes that podcast’s local files (including Bin copies), removes all its Playlist entries including streamed episodes, and unsubscribes. X and outside tap dismiss confirmation. Other shows, bookmarks and comments are preserved.

Android Library navigation uses Gentleface’s library icon, with the original library-lean animation only while selected. The presentation illustrations use its matching static drawing.

Android hold gestures share You → Settings → Hold duration (300–5000 ms, default 1500 ms), with precise numeric entry and full-backup restore. This controls reorder handles/navigation/actions, chapter skip, Play-to-Bin and cover volume activation.

Android 0.23.0-preview adds weekly radio schedules from saved stations: seven-day Library agenda, Radio Player/card shortcuts, active-playback-only switching, optional timed return, overlap validation, and replacement of unlimited slots by the next schedule. Schedules and Library menu position are included in metadata backups. This runs inside the existing playback service; it is not an idle wake-up alarm.

Android offline companions: downloading episodes also fetches publisher episode details, external chapters and the preferred supported transcript. Download-owned transcript caches are excluded from backups. Companion data remains recoverable in Bin and is removed with permanent episode deletion; publisher failures do not fail audio downloads. Existing network restrictions apply.

Appearance → Booster/Zapper lets listeners choose payment terminology. The preference is included in Android full backups; it changes labels, not payment routing, signed event formats, user content or audio volume boost.

Android typography refresh: 21 bundled font families, including original-source Source Sans 3, Public Sans and compact pixel-style Monocraft. Caveat renders larger; removed decorative font selections from old backups safely fall back to Inter. Font files remain excluded from backups.

Discover Recommendations now aggregates direct publisher podrolls from all saved subscriptions, including archived shows. It deduplicates results and respects hidden/subscribed-show visibility. Empty podroll lists stay empty; trending remains a separate choice. Metadata lookups are limited to three concurrent requests and use show-only RSS parsing.

Recommendation caching: Discover reads locally stored results without starting network lookups. Source membership and resolved metadata survive app restarts, including known-empty podrolls. Subscription changes check only unseen sources; Library/download checks reuse fresh feed data and resolve new entries. Removed sources stop contributing, and explicit Refresh rechecks podrolls. The cache is rebuildable and excluded from backups.

Shared colour: optional `theme=RRGGBB` on show, episode, clip and radio links sets a validated per-page accent via player/theme.mjs. Show-to-episode and clip-to-whole-episode navigation preserve it. Missing/invalid values keep defaults; repeated values cannot apply a colour. Text and button foregrounds adjust for contrast. The colour never changes episode identity, signed data or stored account/app preferences. Static-site update only; no Worker deployment is required.

Network controls: a one-time acknowledged startup warning explains mobile-data costs, especially roaming. You → Network offers roaming audio/downloads (off by default), Wi-Fi-only audio streaming and the existing shared download Wi-Fi toggle. Main playback and clip auditions gate remote reads, while downloaded audio remains usable. Browsing, artwork and account/relay traffic can still use data. These settings and warning acknowledgment are included in backups.

The data warning now has separate I understand and do-not-show-on-startup checkboxes, with Close at bottom right. Only the optional second checkbox suppresses future warnings. Its copy refers to searching and recommends overnight podcast downloads for offline listening.

Android timeline gestures: short taps open nearby bookmark markers without seeking. Touch seeking requires the configured Hold duration, gives haptic/position-preview feedback, and applies on release. Movement before activation remains available for tab swipes. Keyboard and accessibility seek actions stay direct.

Radio schedules now use a minimal hourly week timeline with horizontally scrollable weekday columns. Schedule blocks include overnight continuations; tap one for details, its enable toggle, Edit or confirmed Delete. Selected editor weekdays use the theme colour at 50% opacity. Schedule backup data is unchanged.

Android active-streaming indicator: podcast and radio players show Gentleface’s bundled satellite-dish-track animation immediately left of options when using non-Wi-Fi audio, excluding downloaded episodes. The original 3.4-second animation pauses for three seconds between cycles; paused/background players stop animating.

Android funding badges (0.23.19-preview): compact podcast/episode cards identify advertised payment methods from publisher funding/value metadata. Lightning uses a bolt; on-chain Bitcoin uses an orange brand mark; recognized platforms (PayPal, Ko-fi, Patreon, Buy Me a Coffee, GitHub Sponsors, Liberapay, Stripe, Open Collective and GoFundMe) use bundled brand marks; other links use a globe. Badges reuse available metadata without per-card network requests and do not claim wallet compatibility or reachability. Existing support metadata remains backed up; no new preference is introduced.

The platform badge artwork comes from the pinned Simple Icons collection with upstream brand references recorded in the Android source provenance manifest. These badges are a native-app presentation feature; the companion web player’s payment controls are unchanged.

Presentation update: documentation previews preserve links, disclose the complete text on click and remain fully searchable. The public V4V overview describes review-before-payment without specifying a developer-share percentage. The icon guide uses the Android broken/filled heart, satellite streaming indicator and current funding-method brand badges. Brand provenance is in `assets/icons/funding-sources.json`; the Simple Icons collection notice is in `LICENSE-simple-icons.txt`.

Android 0.23.20-preview keeps recipient funding logos independently in the card’s top-right corner, with adjacent compact info/overflow controls below. The streaming satellite indicator uses the theme colour normally and red when Android reports roaming. No new persistent preference or backup field is introduced.

Android 0.23.21-preview adds an English/Slovenian satellite-indicator explainer in You → Network. It describes non-Wi-Fi streaming, red roaming colour, hidden states and possible data charges. No preference or backup field changes.

Android 0.23.22-preview adds You → Appearance → Show support icons on cards. The default-on switch controls podcast/episode badges, including Library and Playlist, and is type-validated in full file/relay backups. V4V recipient icons remain visible regardless of this setting. Both labels and guidance are available in English and Slovenian.

Android 0.23.23-preview adds Recent boosts/zaps and a Failed/incomplete tab in the 99% local payment-history window. The old interrupted heading misleadingly included successful payments. History and You → Downloads offer CSV (confirmed paid recipient legs only) and JSON (all outcomes) of the complete device journal beyond the UI’s latest 100. Amounts are integer sats, times UTC, and available verified confirmation references are retained. External-wallet payments, fees and fiat valuations are not tracked; credentials, invoices and preimages are excluded. Export/review cannot send or retry payments. NWC connection instructions hide after a connection is saved. Financial journals stay device-only and are not replayed through backups.

Android 0.23.24-preview fixes eager archive-decoding memory exhaustion during startup/early playback. Startup uses lightweight episode rows after player preparation, full metadata is scoped to the selected show, and weak database identity caches plus post-save release prevent whole-library retention. Local saved-description search scans on demand; show-only requests and recommendation queues avoid full catalogs. Complete publisher metadata stays on disk; settings and backup formats are unchanged.

Android 0.23.25-preview automatically verifies a pasted/scanned NWC connection when Save is pressed. A successful signed/encrypted read-only get_info response gates encrypted storage; failed or incompatible checks do not save credentials and keep the input available for retry. Checking is shown with disabled input/scanner/save controls. No payment is made; credentials remain device-only and excluded from backups.
