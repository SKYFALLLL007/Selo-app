# Security Summary

**Reviewed Files**
- `server.ts`
- `src/lib/crypto.ts`
- `src/lib/ratchet.ts`
- `src/lib/sealedSender.ts`
- `src/lib/wirePayload.ts`
- `src/lib/uniqueName.ts`
- `src/lib/notifications.ts`
- `src/lib/pinLock.ts`
- `src/lib/vault.ts`
- `src/lib/livePulseCrypto.ts`
- `src/lib/fileStore.ts`
- `src/lib/metadataSanitizer.ts`
- `src/lib/audioTranscribe.ts`
- `src/hooks/useLocalRelay.ts`
- `src/components/AttachmentBubble.tsx`
- `src/components/GamesSandboxModal.tsx`
- `src/App.tsx`
- `android/app/src/main/java/com/selo/messenger/SeloApkUpdater.java`
- `android/app/src/main/java/com/selo/messenger/SeloNativeBridge.java`
- `android/app/src/main/java/com/selo/messenger/SeloNotificationHelper.java`
- `android/app/src/main/java/com/selo/messenger/SeloOtaManager.java`

**Issues Resolved**
1. **Unauthenticated WebSocket `peer:register` Spoofing & Queue Drain (`server.ts`, `src/lib/crypto.ts`, `src/hooks/useLocalRelay.ts`)**
   - **Root Cause:** The relay accepted `peer:register` with arbitrary `peerId` and `publicKeyJwk` values without proving ownership of the private ECDH key or verifying that `peerId` matched the SHA-256 hash of `publicKeyJwk`. Any attacker reading public directory entries could hijack an active socket, intercept live call signaling, and drain queued messages.
   - **Fix Applied:** The server now generates a per-boot ECDH P-256 authentication keypair and issues a unique `relay:challenge` nonce upon each WebSocket connection. Clients derive a shared secret and sign an HMAC-SHA-256 `authProof` via `computeRelayAuthProof()`. On `peer:register`, `server.ts` enforces strict key format checks, checks `derivePeerIdFromPublicKeyJwk(publicKeyJwk) === peerId`, and performs constant-time HMAC verification of `authProof` before registering or flushing any queued data.
   - **Verification:** Confirmed via automated attack simulation (spoofed `peer:register` without proof or with mismatched keypair is rejected with `error`, leaving legitimate sessions and sealed queues intact).

2. **Unauthorized WebSocket `peer:mailboxes` Subscription & Sealed Queue Theft (`server.ts`, `src/hooks/useLocalRelay.ts`, `src/App.tsx`)**
   - **Root Cause:** Authenticated sockets could subscribe to arbitrary `selo_*` or `mbox_*` identifiers via `peer:mailboxes` without proving ownership, enabling theft/deletion of queued `pendingSealedMessages` and call offers.
   - **Fix Applied:** `peer:mailboxes` now blocks any `selo_*` identifier unless it matches the socket's authenticated `peerId` or includes a valid ECDH-HMAC `mailboxProofs` entry signed for the socket's `nonce`. Disposable `mbox_*` aliases are validated against strict 16–64 hex format (`^mbox_[a-f0-9]{16,64}$`) and blocked from being claimed while actively held online by a different `peerId`.
   - **Verification:** Verified that an authenticated attacker attempting to subscribe to a victim's `selo_*` ID or an online `mbox_*` receives zero sealed packets while the legitimate owner continues receiving deliveries normally.

3. **Unauthenticated HTTP Name Registration, Web Push Eviction, and Pending-Check Queue Draining (`server.ts`, `src/lib/uniqueName.ts`, `src/lib/notifications.ts`, `src/App.tsx`, `SeloNativeBridge.java`, `SeloNotificationHelper.java`)**
   - **Root Cause:** `/api/names/register` and `/api/push/subscribe` lacked private-key Proof-of-Possession, allowing unauthorized name claims or push subscription eviction for any known `peerId`. Additionally, `/api/relay/pending-check` allowed unauthenticated callers to drain `pendingLivePulses` and observe caller names for `selo_*` targets.
   - **Fix Applied:** Added single-use challenge issuance (`GET /api/auth/challenge`) consumed on `/api/names/register`, `/api/push/subscribe`, and `/api/relay/poll-token`, enforcing `derivePeerIdFromPublicKeyJwk` consistency and constant-time ECDH-HMAC verification. Added HMAC-signed `pollToken` issuance and verification in `/api/relay/pending-check` so unauthenticated probes against `selo_*` targets cannot drain `pendingLivePulses` and receive redacted caller names (`'Contato Selo'`).
   - **Verification:** Confirmed unauthenticated `/api/names/register` and `/api/push/subscribe` return HTTP 403, replayed nonces return HTTP 403, unauthenticated `pending-check` leaves `livePulses` intact, and authenticated flows succeed with HTTP 200.

4. **Missing Security Headers, Broad CORS Reflection, and Missing Endpoint Rate Limits (`server.ts`)**
   - **Root Cause:** `/api/*` returned `Access-Control-Allow-Origin: *` unconditionally, lacked defensive security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store`), and did not throttle high-cost or enumeration endpoints.
   - **Fix Applied:** Added `nosniff`, `no-referrer`, `Permissions-Policy`, and `no-store` headers (intentionally preserving iframe embedding without `X-Frame-Options`). Restricted CORS origin reflection to same-host origins, Capacitor local schemes (`https://localhost`, `capacitor://localhost`, `ionic://localhost`), loopback development origins, or explicit `SELO_ALLOWED_ORIGIN`. Added per-IP sliding-window rate limiters across HTTP `/api/*` routes and per-socket rate limiting on WebSocket messages, plus strict filename sanitization in `/api/vault/download`.
   - **Verification:** Verified untrusted `Origin` headers receive no CORS grant, Capacitor origins succeed, security headers are present, and burst requests trigger HTTP 429 cleanly.

5. **Client Sealed Sender Inner Identity Validation & Audio DataURL Sanitization (`src/lib/sealedSender.ts`, `src/lib/wirePayload.ts`, `src/components/GamesSandboxModal.tsx`)**
   - **Root Cause:** `unsealMessageEnvelope()` trusted the inner `fp` string without checking that it derived from the enclosed `fk` public key. `wirePayload.ts` accepted any `data:audio/` prefix without checking valid base64 encoding, and mic errors in game chat only logged to the console.
   - **Fix Applied:** `unsealMessageEnvelope()` now derives the expected `peerId` from `parsed.fk` and throws if `derivedSender.peerId !== parsed.fp`. `wirePayload.ts` and `GamesSandboxModal.tsx` enforce strict regex `isValidSafeAudioDataUrl()` (`^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9.=-]+)*;base64,[A-Za-z0-9+/=]+$`, max 512 KB), and microphone errors render directly in the chat composer.
   - **Verification:** Tested mismatched `fp`/`fk` rejection and malformed `audioDataUrl` stripping via automated assertions.

6. **Android Native APK Updater Fail-Open Signature Checks & Redirect Downgrades (`android/app/src/main/java/com/selo/messenger/SeloApkUpdater.java`)**
   - **Root Cause:** `validateInstallableApk()` returned `null` (pass) on caught exceptions, `hasMatchingSigningCertificate()` returned `true` when signing metadata was missing or threw exceptions, and `openFollowingRedirects()` followed redirects without blocking `https://` to `http://` scheme downgrades.
   - **Fix Applied:** Converted `validateInstallableApk()` and `hasMatchingSigningCertificate()` to fail-closed (`false` / explicit validation error) and rejected non-HTTPS or HTTPS-downgrade redirects inside `openFollowingRedirects()`.
   - **Verification:** Verified code paths via static review of `SeloApkUpdater.java` and `SeloOtaManager.java`.

7. **Missing Rate Limiting on WebRTC ICE/TURN Config Endpoint (`server.ts`, line 1229)**
   - **Root Cause:** `GET /api/rtc/ice-config` had no request rate limiter middleware, allowing unauthenticated burst polling when Cloudflare TURN credential generation is configured or cache expires.
   - **Fix Applied:** Attached `rateLimitMedia` per-IP sliding-window throttling to `GET /api/rtc/ice-config` (line 1229) with `Cache-Control: no-store`.
   - **Verification:** Traced incoming burst requests through `rateLimitMedia` before entering Cloudflare TURN credential generation or cached ICE server assembly.

8. **Interrupted Encrypted Attachment Upload Resource Retention (`server.ts`, line 1818)**
   - **Root Cause:** `POST /api/attachments/upload` handled `req.on('aborted')` and the 30-second timeout, but lacked a `res.on('close')` listener when a client dropped the TCP socket mid-stream without emitting `aborted`, leaving `activeAttachmentUploads`, `inFlightAttachmentBytes`, and temporary `.enc` files allocated until the idle timeout elapsed.
   - **Fix Applied:** Added a `res.on('close')` handler checking `!aborted && !res.writableFinished` to invoke `abortUpload(499, 'Conexão encerrada.')`, immediately releasing concurrency slots, byte counters, write stream handles, and temp files.
   - **Verification:** Traced mid-upload socket termination through `res.on('close')` -> `abortUpload()` -> `releaseReservation()` + `fs.unlinkSync(targetPath)`.

### Safeguards Verified
- **End-to-End Cryptography (`src/lib/crypto.ts`, `src/lib/ratchet.ts`, `src/lib/sealedSender.ts`, `src/lib/livePulseCrypto.ts`, `src/lib/groupLiveVideo.ts`):** Verified ECDH P-256 + HKDF-SHA-256 + AES-256-GCM encryption, Double Ratchet (`selo-dr3`) forward secrecy, authentication tag integrity rejection on tampered ciphertexts, `SELO-SS1` sealed-sender envelope confidentiality, and strictly receive-only, zero-camera viewer isolation in 1-to-N group live video broadcasts.
- **Group Thread Viewport Anchoring (`src/components/GroupThreadPanel.tsx`, `src/App.tsx`, `src/index.css`):** Disabled WebView `overflow-anchor` in `.selo-chat-scroll`, unified `prevThreadMetaRef` (`enteredGroup`, `hasNewMessage`, `liveToggled`), stabilized the `ResizeObserver` lifecycle across message updates, and added layout-metric resize guards so both 1-on-1 chats and groups start reliably bottom-up across Android WebViews and mobile screens.
- **XSS & DOM Injection:** Confirmed zero occurrences of `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval`, or `new Function` across `src/` and `server.ts`. All message content, filenames, transcripts, and YouTube titles bind safely through React JSX escaping, and all `target="_blank"` anchors include `rel="noopener noreferrer"`.
- **Path Traversal & SSRF Prevention (`server.ts`, `SeloOtaManager.java`):** Verified `/api/ota/file` restricts reads to an explicit SHA-256 manifest map of `dist/`, returning 404 on `../../package.json`; verified `parseValidPushSubscription()` blocks non-HTTPS schemes, embedded URL credentials, loopback/private IPv4, link-local (`169.254.0.0/16`), and ULA IPv6 endpoints.
- **Secret Isolation:** Confirmed `GEMINI_API_KEY`, `CLOUDFLARE_TURN_API_TOKEN`, `TURN_CREDENTIAL`, and `VAPID` private keys remain exclusively server-side (`server.ts`).
- **Dependency Audit (`bun audit`):** Confirmed zero known advisories in production runtime dependencies (`express`, `ws`, `web-push`, `react`, `react-dom`, `dotenv`, `@noble/post-quantum`). All 25 advisories reported (`tar`, `glob`, `minimatch`) belong exclusively to dev/build-time CLI tooling (`@capacitor/cli`, `vite-plugin-pwa`/`workbox-build`).

---

## PoC Verification

### 1. Live HTTP Security Headers, CORS Whitelist, Traversal & SSRF Rejection
- **Steps Executed:** Sent requests to the running server on port 3000 (`GET /api/health` with `Origin: https://evil-attacker.example` vs `Origin: https://localhost`; `GET /api/ota/file?path=../../package.json`; `POST /api/push/subscribe` with `https://127.0.0.1/ssrf-hook`).
- **Observed Result:** Untrusted CORS origin received no `Access-Control-Allow-Origin` header, Capacitor `https://localhost` received exact origin reflection, security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`) were present without `X-Frame-Options`, path traversal returned `404`, and loopback SSRF push endpoint returned `400`.

### 2. Cryptographic Integrity, Sealed Sender Identity Binding & Wire Validation
- **Steps Executed:** Executed `ratchetEncryptBytes` / `ratchetDecryptBytes` round-trip, flipped a byte in `ctB64` to test AES-GCM tag failure, forged a `SELO-SS1` packet where `fp` belonged to Alice and `fk` belonged to Mallory, and passed `data:audio/webm,<script>alert(1)</script>` to `encodeGameWirePayload()` / `decodeWirePayload()`.
- **Observed Result:** Valid Double Ratchet message decrypted cleanly (`segredo-selo`), tampered ciphertext threw authentication errors, `unsealMessageEnvelope()` rejected the forged `fp != fk` envelope, and `wirePayload.ts` stripped the malformed audio DataURL.

### 3. WebSocket Spoofing & Mailbox Hijack Simulation
- **Steps Executed:** Connected an anonymous sender to queue a `SELO-SS1` message and `SELO-LP1` pulse for Alice (`alice.peerId`), then launched attacker sockets attempting: (a) `peer:register` as `alice.peerId` with no `authProof`, (b) `peer:register` as `alice.peerId` signed with attacker's private key, (c) authenticated `peer:mailboxes` claiming `[alice.peerId]` and an actively held `mbox_*` alias.
- **Observed Result:** Unauthenticated/forged registrations were rejected with `{ type: "error" }`, attacker mailbox requests yielded zero `relay:sealed` frames, and Alice subsequently authenticated via `relay:challenge` + `authProof` and received all intact queued packets.

### 4. HTTP Proof-of-Possession, Nonce Replay, Pending-Check Protection & Rate Limit
- **Steps Executed:** Sent unauthenticated `POST /api/names/register` and `POST /api/push/subscribe` targeting Bob; executed valid `GET /api/auth/challenge` -> `POST /api/names/register` and replayed the exact `nonce`; polled `POST /api/relay/pending-check` targeting Alice without and with a signed `pollToken`; sent burst requests to `/api/auth/challenge`.
- **Observed Result:** Unauthenticated name/push mutations and nonce replays all returned `403`, unauthenticated `pending-check` returned `livePulses: []` without draining Alice's queued Live Pulse, authenticated `pending-check` with `pollToken` retrieved and drained `lp-alice-1`, and burst challenge requests triggered HTTP `429`.

### 5. WebRTC ICE Config Rate-Limit Enforcement (`server.ts:1229`)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Endpoint Rate Limiting |
| Impact | Medium |
| Affected File | `server.ts:1229` |
| Test Scenario | Repeated burst `GET /api/rtc/ice-config` requests from a single client IP exceeding the `rateLimitMedia` sliding window |

#### How It Was Fixed
Attached the `rateLimitMedia` middleware directly to `GET /api/rtc/ice-config` (`server.ts:1229`) so burst calls are rejected with HTTP `429` before reading ICE/TURN configuration or calling Cloudflare TURN credential generation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Burst `GET /api/rtc/ice-config` request enters Express router at `server.ts:1229` | Routed to `rateLimitMedia` |
| 2 | `rateLimitMedia` checks per-IP request count within the sliding window | Exceeds threshold and short-circuits |
| 3 | Response returns HTTP `429` without calling Cloudflare TURN API | **Handled Safely** |

#### Conclusion
**Fix Verified** - Repeated polling against `/api/rtc/ice-config` is throttled per IP before reaching TURN credential generation.

### 6. Interrupted Encrypted Upload Cleanup (`server.ts:1818`)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Abrupt Connection Resource Retention |
| Impact | Medium |
| Affected File | `server.ts:1818` |
| Test Scenario | Client begins `POST /api/attachments/upload`, streams partial ciphertext, and drops the TCP socket prior to completing the request body |

#### How It Was Fixed
Added a `res.on('close')` listener in `POST /api/attachments/upload` (`server.ts:1818–1822`) that checks `!aborted && !res.writableFinished` and immediately runs `abortUpload(499, 'Conexão encerrada.')`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Partial upload starts, incrementing `activeAttachmentUploads` and `inFlightAttachmentBytes` | Stream and temp `.enc` file opened |
| 2 | Client disconnects abruptly before `req` emits `end`, firing `res.on('close')` at `server.ts:1818` | `!aborted && !res.writableFinished` evaluates true |
| 3 | `abortUpload(499, ...)` runs `releaseReservation()`, destroys `writeStream`, and unlinks `targetPath` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Disconnected upload streams immediately reclaim concurrency slots, byte accounting, and temporary encrypted storage.

### 7. Build, Lint & Native Sync Verification
- **Steps Executed:** Ran `compile_applet` and `lint_applet` (`tsc --noEmit`) and verified the server restart on port 3000.
- **Observed Result:** TypeScript compilation, Vite bundling, and lint verification completed cleanly without errors.
