# Voice service plan

Status: written 2026-12-01 (Stage A). Updated the same day after the handover's author reviewed it, with:

- one overall deadline;
- Whisper's listen address;
- an exact rule for which addresses may be fetched;
- the busy-tap rule;
- the speech for each library outcome;
- the checks in steps 2, 4, 6 and 9.

Waiting for the user's approval. No code yet.

This plan follows `davbar-voice-service-handover.md` and its addendum of 2026-12-01; where they differ, the addendum wins. Both live outside the repo, so everything this work depends on is repeated here.

## Goal

Speak to the Home Assistant app on an Android phone, and the tap's screen changes:

- "Update tap 1 with the kicked screen" shows Keg empty on tap 1.
- "Show the keg ready screen on tap 2" shows Keg ready on tap 2.
- "Tap 3 kicked yesterday" shows Keg empty dated yesterday.
- "Update tap 1 with Sour Batch Kids from KegLand" searches KegLand's website for "sour batch kids", puts the top product's image on tap 1, and saves it to tap 1's library.

## How it fits together

```text
Phone: HA app, Assist mic (tapped, never always listening)
  │ speech
  ▼
Home Assistant (container, host network) on the Pi
  Whisper turns speech into text (about 8s on a Pi 4)
  a custom sentence matches, e.g. "update tap {tap} with {beer} from KegLand"
  intent_script calls rest_command
  │ POST http://127.0.0.1:8787/show, bearer token, JSON
  ▼
Voice service (this work: container, host network, listening on 127.0.0.1 only)
  ├─ keg state: asks the tap, draws with the web app's drawKegState, encodes Spectra 6
  ├─ beer: searches KegLand, fetches the image, composes it as the web app does, encodes
  ├─ POST /image to the tap (and POST /library for a beer)
  └─ answers with JSON, including a sentence for Home Assistant to say
  │
  ▼
Tap: http://davbar-tapN.local (resolved through the Pi's Avahi)
```

Home Assistant reads the service's `speech` field back, so the phone shows (and can say) what happened: "Sent Keg empty to Tap 1."

The service has no natural-language parsing; Home Assistant's own sentence matching does that, with no AI conversation agent.

## Facts it depends on

From the repo (commit `1189a47`) and the user's tests on the Pi (2026-12-01):

- **Taps.** `config/tap-1.json` to `tap-3.json`: host `davbar`, IDs `tap1` to `tap3`. `loadDeviceConfig()` in `app/scripts/device-config.ts` already turns one profile into the list of all three (`config.taps`, each with `deviceName`, `deviceId` and `url`, such as `http://davbar-tap1.local/`). The per-tap `fit` values are applied by the firmware (`esp32/lib/Strip/ScreenLayout.cpp`), never by the service.
- **Layout comes from the tap, not its profile.** `GET /status` has a top-level `noLaser`. When it's true, the tap has no laser on purpose and the picture is the whole 400 x 600 screen (120,000 bytes); otherwise it's the 400 x 400 square (80,000 bytes). A keg state's border is drawn for one or the other (`drawKegState(..., height)`), so the service asks first.
- **Last line.** `GET /status` also has `image.source`, the current picture's source. If `readPictureSource()` gives `{ kind: 'keg' }` with the same state, its `line` is the one `pickLine()` avoids. No state file is needed. The web app remembers its own last line in each browser, separately.
- **`POST /image`.** Body `application/octet-stream`, exactly 80,000 or 120,000 bytes. A `source` query parameter (at most 1,024 bytes, from `sourceText()`) for a keg state: `{ kind: 'keg', state, line, date: date.toISOString() }`. A beer goes with no source, as from the web app. The tap answers before redrawing (the redraw is queued and takes about 22s), so the service says "sent", not "showing".
- **`POST /library`.** Multipart, fields `image` (`image.jpg`) and `thumbnail` (`thumbnail.jpg`). The picture is the composed 400 x 400 square before the six colours, a JPEG of at most 70 KiB, made by trying qualities 0.9 down to 0.4 until it fits (as `jpegOf()` in `app/web/src/library.ts`). The thumbnail is 200 x 200, at most 16 KiB. Answers:
  - `{ success: true, id, saved }`, where `saved: false` means the tap already had it and marked it shown;
  - `{ full: true, message }` when the library is full;
  - 503 while another beer is being saved.

  The ID is the JPEG's CRC-32. The web app never saves keg states to the library, and saves a beer only after `POST /image` succeeds; the service does the same.
- **The taps have no authentication**, only CORS on `/library`. The service's token protects the service, nothing more.
- **Keg lines.** `config/keg-lines.json`, loaded and checked by `loadKegLines()` in `app/scripts/keg-lines.ts` with the web app's rules (`app/web/src/keg-line-rules.ts`).
- **Dates.** "Kicked 9 Nov", from `dateLine()` with `toLocaleDateString('en-AU')` in the process's time zone. Today is the current time, and yesterday is `yesterday()`, midday the day before, as the web app's Today and Yesterday buttons.
- **Fonts.** `app/web/src/fonts/permanent-marker.woff2` and `roboto.woff2`. Roboto is a variable font (weight 400 to 700), and the stamp is drawn at 700.
- **Beer composition.** `drawImageInSquare()` in `app/web/src/screen.ts`, at `FIT_ZOOM`, centred, on `DEFAULT_BACKGROUND` (solid white, in `app.tsx`). It allows for the case's frame, which hides 14px at the sides and 9px at the top. On a whole-screen tap the background fills the 100px bands above and below. The library keeps the square.
  Since step 6, the default image background is white in the square and the blurred picture (the Background picker's blur) on the whole screen, in both the web app and the service (`defaultImageBackground()`): the user's choice, 2026-12-01. KegLand's pictures are square and fill the square, so the library gets the same JPEG, and ID, from either kind of tap.
- **KegLand** is a Shopify store. `GET https://kegland.com.au/search/suggest.json?q=sour%20batch%20kids&resources[type]=product` returns JSON. Its `resources.results.products[]` items each have `title`, `url`, `image` and `featured_image.url`. The top item for "sour batch kids" was "Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit)", with its image under `https://cdn.shopify.com/s/files/1/0667/3019/7248/files/` (WebP). KegLand answered some requests with 429 (`Retry-After: 60`). Its robots.txt allows search, and asks agents doing "browser shopping actions" to use its UCP/MCP endpoint; one search per voice command isn't shopping.
- **KegLand and automated requests** (checked 2026-12-01, step 5):
  - **User agent.** A request with a browser's user agent (`Mozilla/5.0`) gets Cloudflare's challenge page instead: 403, `cf-mitigated: challenge`, "Verifying your connection...". One that says honestly what it is gets the JSON. So the service sends `keg-display-voice-service/1.0 (home automation)`.
  - **agents.md.** KegLand's `agents.md` says server-to-server agents must sign their requests with Web Bot Auth, with keys published at a public HTTPS address. It also says to prefer its UCP/MCP tools. Those answer without login, but `search_catalog` needs `meta.ucp-agent.profile`, the address of a published agent profile.
  - **The user's decision.** Use `suggest.json` with the honest user agent, as robots.txt allows. If KegLand turns it away, the beer command answers `source_failed` and keg states still work. KegLand's agent route (UCP, plus Web Bot Auth with its keys published through Caddy) is the way forward if that happens.
- **Picture size.** The CDN takes a `width` parameter: Sour Batch Kids is 2048 x 2048 (460 KB) as stored, and 800 x 800 with `width=800` (107 KB as WebP). It sends WebP or JPEG depending on `Accept`.
- **The Pi.** Raspberry Pi 4, Debian 13 (arm64), Home Assistant Core 2026.11.3 in a container with host networking, with no speech-to-text yet. The Pi resolves `.local` names through Avahi: `avahi-daemon` is active, nsswitch has `hosts: files mdns4_minimal [NOTFOUND=return] dns`, and `/run/avahi-daemon/socket` is `srw-rw-rw-`.
- **Docker on the Pi.** On the default bridge network, containers have no outbound network at all: no DNS, and `curl http://<tap 1's address>/` timed out. With `--network host`, a container reached tap 1 (302) and kegland.com.au (200). With `libnss-mdns` installed, the nsswitch line above and the Avahi socket mounted, it resolved `davbar-tap1.local`. So host networking is needed. Fixing the bridge isn't part of this work.

## Design

### Package

`app/voice-service`, named `@chromeq/davbar-voice-service`, set up like `spectra6` and `rapt-laser` (scripts `compile`, `lint`, `lint:fix`, `test`, `outdated`, plus `dev`, `dev:search`, `dev:show`, `bundle` and `samples`).

Dependencies (as built, step 7):

- `@napi-rs/canvas` (exact version) and `sharp` (`catalog:`): the only packages the container installs, as they're native.
- Dev: the shared code, bundled into the service, so needed only to build it: `@chromeq/davbar-spectra6`, `@chromeq/davbar-web` and `davbar-keg-display` (all `workspace:*`).
- Dev: `tsx`, `vitest`, TypeScript and the ESLint set (all `catalog:`), `esbuild` (exact version; already allowed to build in `pnpm-workspace.yaml`), and `@fontsource/roboto` for a font test.

| Module | Does |
| --- | --- |
| `src/main.ts` | Reads the settings, registers the fonts, loads taps and lines, starts the server |
| `src/settings.ts` | Environment: `VOICE_SERVICE_TOKEN` (required, at least 32 characters), `PORT` (default `8787`); it always listens on `127.0.0.1`, as `HOST` was dropped after review so no environment can open it to the network, `DAVBAR_CONFIG_DIR`, `DAVBAR_FONTS_DIR` |
| `src/server.ts` | `node:http`: routes, token check, body limit, errors, one log line per request |
| `src/request.ts` | Checks the JSON body at runtime and turns it into a typed command |
| `src/taps.ts` | The configured taps, from `loadDeviceConfig()`; the only place a tap's address comes from |
| `src/tap-client.ts` | `GET /status`, `POST /image`, `POST /library`, with time limits and no redirects |
| `src/canvas.ts` | `@napi-rs/canvas`: font registration, and the one documented cast from its context to the web code's `CanvasRenderingContext2D` |
| `src/keg-picture.ts` | Line, date, `drawKegState()`, pixels, `encodeSpectra6()` |
| `src/beer-picture.ts` | `drawImageInSquare()`, the encoded picture, and the library JPEG and thumbnail (sharp, with the same quality steps) |
| `src/safe-fetch.ts` | The only way out to the internet (see Fetching from KegLand safely) |
| `src/kegland.ts` | The search and image fetch, through `safe-fetch` |
| `src/commands.ts` | Runs a command for one tap at a time, and builds the answer and its `speech` |

Notes:

- **Shared code.** The service imports the web app's and the repo scripts' code as workspace packages, never by `../../` paths, so pnpm and the Docker build know what it needs. These are `@chromeq/davbar-web` (the web app) and `davbar-keg-display` (the workspace root, `app/package.json`, which holds `app/scripts`). Each one's `exports` lists only what the service uses, and an export is added when the service first needs it.
- **Paths.** The scripts in `app/scripts` find the repo from their own file's location, which changes once bundled. So the service always passes them absolute paths built from `DAVBAR_CONFIG_DIR`.
- **TypeScript setup.** `tsconfig.json` uses bundler module resolution, as the web code's imports have no extensions. It includes the DOM types, as the shared web files use them. ESLint's `no-restricted-globals` bans `window`, `document` and `localStorage` in `voice-service/src`, and a test checks they're undefined while drawing.
- **Running.** In development the service runs with `tsx`. In the container it runs from an esbuild bundle (`dist/main.js`), with `sharp` and `@napi-rs/canvas` left as packages, as plain Node can't run the shared code. For example, spectra6's `main` is `src/index.js`, which doesn't exist.

### Changes to the web app (as small as possible)

- **Keg lines.** Move `declare const __KEG_LINES__` and the `kegLines` export from `keg-states.ts` into their own module, imported by `app.tsx` and `keg-states.test.ts`. `drawKegState()` doesn't use them, and `keg-states.ts` then loads in Node with no globals.
- **Default background.** Move `DEFAULT_BACKGROUND` from `app.tsx` to `screen.ts` and export it.
- **Package.** Rename the web app's package from `@chromeq/davbar-keg-display` to `@chromeq/davbar-web`, so it isn't confused with the workspace root (`davbar-keg-display`). Give it an `exports` map for the files the service shares (`keg-states`, `screen` and `fonts/*`).
- **JPEG qualities.** Export `JPEG_QUALITIES`, the list `jpegOf()` in `library.ts` already tried, so the service makes its library JPEGs with the same steps (step 6).
- **Whole-screen background.** On a tap with no laser on purpose, an image starts on its own blurred copy rather than white, until another background is picked (`defaultImageBackground()` in `screen.ts`; the user's choice, step 6). The service composes its beers with the same default.

Nothing else changes, and the web app looks and behaves the same.

### API

The service listens on `127.0.0.1:8787` only. Home Assistant (also on the host network) is the only caller.

`GET /health` answers `200 {"ok":true}`, with no token. Docker's health check uses it, and it reveals nothing.

`POST /show` needs:

- `Authorization: Bearer <token>`
- `Content-Type: application/json`
- a body of at most 4 KiB.

Unknown fields are refused. The two forms:

```json
{ "tap": "tap1", "action": "keg-state", "state": "empty", "date": "yesterday" }
```

| Field | Values |
| --- | --- |
| `tap` | a configured tap ID: `tap1`, `tap2` or `tap3` |
| `action` | `keg-state` |
| `state` | `empty` or `ready` |
| `date` | optional: `today` (default) or `yesterday` |

```json
{ "tap": "tap1", "action": "beer", "source": "kegland", "query": "sour batch kids" }
```

| Field | Values |
| --- | --- |
| `tap` | as above |
| `action` | `beer` |
| `source` | `kegland`, the only source for now |
| `query` | 2 to 60 characters once trimmed (trailing punctuation from speech removed): letters, digits, spaces and `' & - .` |

A successful answer is 200:

```json
{
  "ok": true,
  "speech": "Sent Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit) to Tap 1, and saved it to its library.",
  "tap": "tap1",
  "display": "sent",
  "product": { "title": "Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit)" },
  "library": { "outcome": "saved" }
}
```

- `product` and `library` are `null` for a keg state.
- `library.outcome` is `saved`, `already-saved`, `full` or `failed`, with `message` for the last two.

A partial success is still `ok: true`: the picture was sent, the library save didn't work, and `speech` says so.

A failure Home Assistant should read out is also 200, so it always gets a sentence to say whatever `rest_command` does with error statuses: `{ "ok": false, "code": "...", "speech": "..." }`.

Mistakes in the request or the setup use 4xx with `{ "ok": false, "code": "...", "message": "..." }`. Messages name the field that's wrong. They never include a stack trace, the token or the body.

| Status | Code | When |
| --- | --- | --- |
| 200 | `tap_unreachable` | The tap didn't answer in time |
| 200 | `tap_busy` | Another request for that tap is still running |
| 200 | `tap_refused` | The tap answered with an error (its message is passed on) |
| 200 | `beer_not_found` | KegLand found no product with an image |
| 200 | `source_busy` | KegLand answered 429 |
| 200 | `source_failed` | KegLand or its image failed: an error status, wrong type, too big, too slow, or not an image |
| 200 | `timed_out` | The request's deadline passed before the picture was sent (see Deadline) |
| 400 | `invalid_request` | Malformed JSON, a missing or unknown field, or a value not allowed |
| 401 | `unauthorized` | Missing or wrong token (the same answer for both) |
| 404 | `not_found` | Unknown path |
| 405 | `method_not_allowed` | Wrong method for the path |
| 413 | `too_large` | Body over 4 KiB |
| 415 | `unsupported_media_type` | Not `application/json` |
| 500 | `internal` | Anything unexpected; the details go only to the log |

### Token

- **Setting it.** The token comes from `VOICE_SERVICE_TOKEN`, in an env file on the Pi (mode 600) that is never committed; the repo has `voice-service.env.example`. Home Assistant keeps the same token in its `secrets.yaml`.
- **Checking it.** The service compares SHA-256 digests of the given and expected tokens with `crypto.timingSafeEqual`, and refuses to start without a token.
- **Logging.** The log has the method, path, status, time taken, tap and action, never headers or bodies. A health check that passes gets no line (changed in step 9: Docker's check every 30s buried the requests).

### Deadline

Each `POST /show` has one deadline, **45s** from when it arrives. A single abort signal carries it through every step. Each step has its own limit too, and gets whichever is shorter, its limit or the time left:

| Step | Its own limit |
| --- | --- |
| Tap `GET /status` | 5s |
| KegLand search | 8s |
| KegLand image | 12s |
| Tap `POST /image` | 15s |
| Tap `POST /library` | 15s |

So a request always answers within 45s and a little more for writing the answer, however slow each step is. The limits add up to more than 45s on purpose: the deadline, not their sum, bounds the request.

Home Assistant's `rest_command` gets `timeout: 60`, leaving 15s spare, so normally Home Assistant hears the answer rather than giving up first. A keg state needs at most 20s (status, then upload).

When the deadline passes:

- **Before the picture is sent:** `timed_out`, with `speech` such as "That took too long, so nothing was sent to Tap 1."
- **While `POST /image` is still waiting for the tap:** `timed_out`, with "Tap 1 didn't confirm the picture in time. It may still show it."
- **After `POST /image` succeeded, while saving to the library:** a partial success, with `library: { outcome: 'failed', message: 'it ran out of time' }`.

### One request per tap at a time

A second request for a tap whose request is still running gets `tap_busy` straight away. Requests for different taps run side by side.

A tap can't stay marked busy:

- The mark is cleared in a `finally` block when the request ends, whether it worked, failed or threw.
- Every request ends by its deadline.
- The request doesn't depend on Home Assistant still listening. If Home Assistant disconnects or times out, the request still finishes or reaches its deadline, and the tap is free again.

### Keg state, step by step

1. `GET /status` from the tap, for `noLaser` and `image.source`.
2. Choose the line with `pickLine(lines[state], last)`, and the date (now, or `yesterday()`).
3. Draw on a 400 x 400 or 400 x 600 `@napi-rs/canvas` canvas with `drawKegState()`.
4. Encode the pixels with `encodeSpectra6()`.
5. `POST /image?source=...` with the bytes.
6. Answer, for example "Sent Keg empty to Tap 1."

### Beer, step by step

1. Search KegLand and take the top product with an image. If there's none, answer `beer_not_found`.
2. Fetch the image (at most 8 MiB). Decode it with sharp, limiting its pixels, into an image the canvas can draw.
3. `GET /status` from the tap, for `noLaser`.
4. Compose the square, and the whole screen when `noLaser` is set, with `drawImageInSquare()`. Encode it and `POST /image`, with no source.
5. Only if that worked:
   - make the library JPEG from the square (sharp, fixed settings, qualities 0.9 to 0.4 until it's at most 70 KiB) and the thumbnail (200 x 200, at most 16 KiB);
   - `POST /library`, and report the outcome separately.

The `speech` only says the beer was saved when it was. For each library outcome:

| Outcome | `speech` |
| --- | --- |
| `saved` | "Sent X to Tap 1, and saved it to its library." |
| `already-saved` | "Sent X to Tap 1. It was already in its library." |
| `full` | "Sent X to Tap 1, but its library is full, so it wasn't saved." |
| `failed` | "Sent X to Tap 1, but it wasn't saved to its library: (reason)." |

A test checks each sentence.

Asking for the same KegLand beer again makes the same JPEG bytes (same image, same settings, pinned sharp), so the tap answers "already saved" and keeps no duplicate. Tests check this byte for byte:

- The same picture made twice gives identical bytes.
- A fixture image's JPEG has a recorded CRC-32. A sharp upgrade that changes the bytes fails this test, and its comment explains why that matters: beers saved before the upgrade would no longer be recognised, so each would be saved again. The fixture is a made-up picture (`tests/fixtures/beer.png`), not KegLand's photo, which isn't the repo's to keep. Step 7 runs this test on arm64 too, as the Pi's build could draw or encode a pixel differently.

Two cases still make a second entry, and the docs will say so:

- the same beer saved before from the web app, whose browser makes different JPEG bytes;
- KegLand changing its photo.

The user chose to keep these as two copies rather than add a look-alike check (2026-12-01); a second copy can be removed in the web app's Library. Names would catch the first case (see Follow-ups).

### Fetching from KegLand safely

The handover's reviewer pointed out that checking a name's address and then connecting separately leaves a gap: DNS can answer differently the second time (rebinding). An allowlist of names doesn't close that. The service closes it like this.

1. **Only two kinds of request leave the service.**
   - Requests to the taps use addresses from `config/tap-*.json`; nothing in a request can change them.
   - Everything else goes through `safe-fetch`, which only allows:
     - `https://kegland.com.au/search/suggest.json`;
     - paths under `https://cdn.shopify.com/s/files/1/0667/3019/7248/`.

   URLs must be `https:` on port 443, with no user name or password, and an exact host. An IP address as the host never matches, which matters because Node doesn't look up IP addresses at all. Image URLs from the search are resolved against `https://kegland.com.au/`, then checked the same way.
2. **The address is checked inside the connection that uses it.**
   - `safe-fetch` makes the request with `node:https` and gives it its own `lookup` function. Node calls that function while opening the socket. It resolves the name and checks every address returned. It hands the socket only addresses that passed.
   - If any address is blocked, the request fails before connecting. There's no second lookup, so there's nothing to rebind between the check and the connection.
   - It handles both ways Node calls `lookup`: for one address, and for all of them (`all: true`, used to try both IPv4 and IPv6).
   - Each request opens its own connection (`agent: false`), so no socket is reused without its own check.
3. **Only global unicast addresses are allowed.** The exact rule, written the same way in the code's comment and in `docs/voice-service.md`, comes from the IANA IPv4 and IPv6 Special-Purpose Address Registries, as of 2026-12-01. It's checked with `net.BlockList` (built into Node).
   - **IPv4:** allowed unless the address is in one of these blocks:
     - `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`;
     - `192.0.0.0/24`, `192.0.2.0/24`, `192.31.196.0/24`, `192.52.193.0/24`, `192.88.99.0/24`, `192.168.0.0/16`, `192.175.48.0/24`;
     - `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`;
     - `224.0.0.0/3` (multicast, reserved and broadcast).

     A few of these are reachable from the internet (such as AS112), but refusing them costs nothing here.
   - **IPv6:** allowed only inside `2000::/3` (global unicast), and outside the special-purpose blocks within it:
     - `2001::/23` (IETF protocol assignments, including Teredo, benchmarking and ORCHID);
     - `2001:db8::/32` and `3fff::/20` (documentation);
     - `2002::/16` (6to4, which carries an IPv4 address inside).

     Everything outside `2000::/3` is refused. That includes `::`, `::1`, IPv4-compatible addresses, NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`), `100::/64`, `fc00::/7`, `fe80::/10` and `ff00::/8`.
   - **IPv4-mapped IPv6** (`::ffff:0:0/96`) is unwrapped and judged by the IPv4 rule.
   - **Anything else is refused:** an address with a zone ID (`fe80::1%eth0`), anything `net.isIP()` doesn't accept, and an empty answer.
   - **One bad address fails the lookup.** If any address in an answer is refused, the whole lookup fails, even if others would pass.

   This matters more because the service shares the Pi's network: without it, a crafted answer could reach Home Assistant on `127.0.0.1:8123` or the router.
4. **TLS is a second, separate barrier.** The certificate must be valid for `kegland.com.au` or `cdn.shopify.com`, as Node checks by default with the host name as `servername`. A rebinding answer pointing at a device on the LAN can't present one.
5. **Redirects are followed by hand.**
   - At most 3 hops. Each `Location` is resolved against the current URL and goes through steps 1 to 4 again.
   - A redirect leaving the allowlist, dropping to `http:`, or going to an IP address stops the request.
6. **No proxies.** Each request uses its own connection (`agent: false`), not Node's shared agent, which is the one that can pick up `HTTP(S)_PROXY`. The container doesn't set `NODE_USE_ENV_PROXY`, and a test checks that a proxy variable set during the test is ignored.
7. **Limits on what comes back.** Each request has its own time limit, and the body is counted as it arrives and cut off at its limit (search 256 KiB, image 8 MiB). The type must be `application/json` for the search, or `image/webp`, `image/jpeg` or `image/png` for the image. sharp's `limitInputPixels` refuses huge images.

Tests (step 5) prove each part without touching the internet:

- The address rule, as a table of cases:
  - the first and last address of every refused block, IPv4 and IPv6;
  - mapped addresses in both forms (`::ffff:127.0.0.1` and `::ffff:7f00:1`);
  - IPv4-compatible (`::7f00:1`);
  - NAT64 (`64:ff9b::a00:1`);
  - 6to4 (`2002:c0a8:1::1`) and Teredo (`2001:0:4136:e378::1`);
  - a zone ID;
  - an empty answer;
  - an answer mixing a public address and a refused one;
  - public addresses accepted, such as `1.1.1.1` and `2606:4700:4700::1111`.
- The lookup function gives the same answer whether Node asks for one address or for all of them.
- A request to an allowed name whose stubbed lookup answers `127.0.0.1` fails before any connection, so a local test server never sees it.
- Redirects to another host, to `http:`, to an IP address, or past 3 hops are refused.
- A body over its limit, a response that's too slow, and the wrong type are each refused.

### Docker

Base image `node:26-trixie-slim` (Debian, glibc; Alpine's musl can't load `libnss-mdns`). Two stages, both on the target platform, so the native packages are the arm64 ones:

1. **Build:** pnpm install, test, bundle, then `pnpm deploy --prod`, which installs just the production packages, as the lockfile pins them.
2. **Run:**
   - the bundle (`dist/main.js`, and `dist/draw.js`, which draws a keg state to a PNG on stdout, to check the image draws, with no tap or network) and production packages only;
   - the two fonts and `config/` (tap profiles and keg lines), copied in at build time;
   - `libnss-mdns`, installed with `DEBIAN_FRONTEND=noninteractive`, with the nsswitch `hosts:` line written explicitly.

The build context is the repo root, as `config/` is outside `app/`. `Dockerfile.dockerignore` lets in only what the build needs, so never `config/secrets.json` or a token file. Changing the keg lines means rebuilding the image, just as it means re-uploading the web app to the taps.

The base image's tag moves: each build takes the newest Node 26 and Debian fixes (Node 26.14.0 on 2026-12-01). It isn't pinned by digest, which would need updating by hand; the library's JPEGs come from the pinned sharp, not from Node.

`app/voice-service/compose.yaml` (an example for the Pi):

| Setting | Value |
| --- | --- |
| `network_mode` | `host`, with the service listening on `127.0.0.1` |
| `build` | `network: host` too, as builds on the Pi's bridge network can't download anything |
| Volumes | `/run/avahi-daemon/socket:/run/avahi-daemon/socket` |
| `env_file` | the token file |
| `environment` | `TZ=Australia/Melbourne` |
| User | non-root |
| Lockdown | `read_only: true`, `tmpfs: /tmp`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]` |
| Health check | `node` fetching `/health`, in the Dockerfile |
| `restart` | `unless-stopped` |
| Persistent state | none |
| `logging` | `json-file`, at most 3 files of 1 MB, for the Pi's SD card |

Whisper's compose example sits next to it in the docs.

- **Image.** `rhasspy/wyoming-whisper`, pinned by digest (recorded in step 9: `sha256:ac3fdbdb…`, with arm64 and amd64 builds, in the docs' example).
- **Network.** Host networking, as it downloads its model from Hugging Face on first start.
- **Model storage.** A volume for `/data`, where the model is kept.
- **Listen address, set explicitly.** The command is `--uri tcp://127.0.0.1:10300 --model ... --language en`. The image's `run.sh` starts the server with `--uri 'tcp://0.0.0.0:10300'` followed by the container's arguments, so the later `--uri` wins: Python's `argparse` keeps the last value given. The server's README also documents a `WYO_WHISPER_URI` variable, but the published image pins wyoming-faster-whisper 2.5.0, and its `run.sh` doesn't check that variable, so the plan doesn't rely on it. Step 9 found the published image is now wyoming-faster-whisper 3.x, started by `docker_run.sh`, which also puts the container's arguments last, so the `--uri` still wins (`ss` showed `127.0.0.1:10300`).
- **Checks.** Step 9 confirms the listen address on the Pi (see there).

### Home Assistant (documented, then applied by the user step by step)

- **Speech-to-text.** Whisper (`rhasspy/wyoming-whisper`), with host networking, listening on `127.0.0.1:10300` only (see Docker), and the Wyoming integration pointed at it. The model size is chosen on the Pi in step 9, trading speed against accuracy on beer names: `base-int8` (`tiny-int8` misheard "Update tap one with Drop Bear Draught from KegLand" as "Update Tap on Dropbedraft from Kigland").
- **Assist pipeline.** Home Assistant's built-in conversation agent, Whisper for speech-to-text, and no text-to-speech at first; the app shows the reply. Piper can be added later.
- **Custom sentences.** `custom_sentences/en/davbar.yaml`:
  - two intents, `DavbarKegState` and `DavbarBeer`;
  - lists: `tap` ("1" or "one" becomes `tap1`), `keg_state` ("kicked", "empty" and "keg empty" become `empty`; "ready", "keg ready" and "cleaned" become `ready`), and a wildcard `beer`;
  - "yesterday" in a sentence sets the date.

  The sentences are written so the two intents can't be confused:
  - Every beer sentence ends "from KegLand", and only beer sentences have the wildcard. Step 9 added "to" beside "with", and an optional "the" before KegLand, as Whisper wrote them.
  - Keg-state sentences have no wildcard, so they match only a whole sentence made of known words.

  The `tap` list takes numbers as words, and words Whisper may write instead (such as "to" or "too" for two). Each is added only after it's tested, as some could clash.
- **Testing the sentences.** Developer tools → Assist in Home Assistant shows which intent and slots a typed sentence matches, without running anything. The docs list sentences with the intent and slots each should give. Step 9 tries every one:
  - "update tap one with the kicked screen": Keg empty on tap 1;
  - "show the keg ready screen on tap 2";
  - "tap 3 kicked yesterday";
  - beer names containing "kicked", "ready" or a number, such as "update tap 1 with Ready Set Go from KegLand": the beer intent, with the whole name;
  - "update tap two with sour batch kids from kegland", in lower case as Whisper might write it;
  - the words Whisper may use for numbers, such as "tap to".
- **Actions.** `intent_script` calls `rest_command.davbar_show` with the slots, keeps its response in a `response_variable`, and says the response's `speech`.
- **The request.** `rest_command.davbar_show`: `POST http://127.0.0.1:8787/show`, `Authorization` from `secrets.yaml`, a JSON payload template, and `timeout: 60` (see Deadline).
- **Before Whisper.** Typing a sentence into Assist tests everything except speech, so step 9 starts there.
- **Checking.** The exact YAML is checked against the docs for Home Assistant 2026.11.

## Steps

Each step is agreed with the user before it starts, and ends with something to check. The agent never uploads to a tap, deploys, or changes the Pi. Where a step needs that, the user runs the commands one at a time, each explained, with a check before the next.

0. **This plan,** approved by the user and reviewed by the handover's author.
1. **Web app changes:** move `kegLines` and `DEFAULT_BACKGROUND`, as above.
   Check: the web app's tests, lint and build pass, and the page behaves the same.
2. **Package and keg-state drawing in Node:**
   - the package, with its tsconfig, ESLint and Vitest;
   - font registration (confirming `@napi-rs/canvas`'s font API from its installed types);
   - drawing both states at both sizes, and encoding them.

   Check: tests for sizes (80,000 and 120,000 bytes), no browser globals, and fonts registered. `pnpm --dir app/voice-service samples` writes PNGs of all four. The user compares them with the web app's own pictures, looking especially at the stamp's bold weight. **The step is done only when the user approves them.**
3. **Tap client and the keg-state command:** `GET /status`, choosing the line, and `POST /image` with its source.
   Check: tests against a fake tap on `127.0.0.1` (path, query, headers, byte count), plus a small command for the user to run from the laptop. For example, `pnpm --dir app/voice-service dev:show --tap tap1 --keg empty` puts Keg empty on tap 1's real screen.
4. **HTTP API:** server, token, request checks, errors, health, logging, the deadline and the one-request-per-tap rule. The keg-state request only; the beer's request checks come with its command in step 6.
   Check:
   - tests for the cases in the handover: token missing or wrong; bad tap, action or state; oversized or malformed bodies; no stack traces or token in answers or logs (only an unexpected error, a 500, puts its stack in the log, as its details);
   - the deadline: a request still waiting on a tap when its deadline passes answers `timed_out` then. The tests use a short deadline: with the real limits, a tap that never answers gives `tap_unreachable` after 5s (status) or 15s (picture), well before 45s;
   - the tap is free again after a request that worked, one that failed, one that threw, one that hit its deadline, and one whose caller disconnected halfway.

   Then the user runs the service on the laptop and sends one `curl` to put Keg ready on tap 1.
5. **Safe fetch and the KegLand search,** as in Fetching from KegLand safely. The search is tested with a trimmed copy of a real `suggest.json` response saved in the repo as a fixture.
   Check: the tests listed in that section. `pnpm --dir app/voice-service dev:search sour batch kids` shows what a name finds and fetches its picture, touching no tap, for trying names as Whisper might write them.
6. **The beer command:** its request checks, then compose, encode, upload, then save to the library, with each outcome reported separately.
   Check:
   - tests for saved, already saved, full, failed, and partial success (including the deadline passing during the library save), with the `speech` for each;
   - JPEG bytes identical when made twice, and the recorded CRC-32;
   - a PNG of the composed Sour Batch Kids picture, which the user approves (the step isn't done until then): `pnpm --dir app/voice-service dev:search sour batch kids` writes it to `out/`, with the panel's version, the whole screen and the library's JPEGs;
   - the user runs it against tap 1 (`pnpm --dir app/voice-service dev:show --tap tap1 --beer "sour batch kids"`), then sees the beer in the web app's Library.
7. **Docker:** the Dockerfile, `compose.yaml` and `voice-service.env.example`.
   Check, on the laptop once the user has installed `docker-buildx` and `qemu-user-binfmt`:
   - an arm64 build;
   - that image (under emulation) drawing a keg state to a file;
   - its health check passing.

   Done 2026-12-01: all three pass. The arm64 build runs all the tests as arm64, including the library JPEG's recorded CRC-32, so a beer gets the same ID on the Pi. The image also listens on `127.0.0.1` only (the laptop's LAN address was refused), answers 401 without the token, runs read-only, and resolves `davbar-tap1.local` through Avahi. The laptop has no `docker compose` plugin, so `compose.yaml` is first run on the Pi, in step 9, which checks the plugin is there.
8. **Docs:** `docs/voice-service.md` (architecture, API, line choice, the KegLand limits, library saving, the token, Home Assistant setup, Docker, local development, deploying, limitations), and a link from `README.md`.
   Check: the user reads it. Then, if the user agrees, commit, push and open a pull request against `master`, but don't merge.
9. **On the Pi, guided, as the manual test before merging:**
   - clone the branch;
   - make the env file and token;
   - build and start the service, and check `/health`;
   - from the Pi, put Keg empty on a tap with `curl`;
   - Whisper (after confirming the image has an arm64 build) and the Wyoming integration;
   - check that the service and Whisper listen only on the Pi itself:
     - `sudo ss -ltnp` must show `127.0.0.1:8787` and `127.0.0.1:10300`, and never `0.0.0.0`, `*`, `[::]` or the Pi's LAN address for either;
     - from the laptop, connecting to the Pi's LAN address on 8787 and 10300 must be refused;
   - the Assist pipeline;
   - sentences, `intent_script`, `rest_command` and the secret;
   - every sentence in the docs' list in Developer tools → Assist, matching the intent and slots expected;
   - typed Assist;
   - voice from the phone, for both keg states and a KegLand beer.

   Each part is one command at a time with its check.
   Check: all three voice commands work on a real tap. The user merges.

   Done 2026-12-02, with Home Assistant 2026.11:
   - The service built on the Pi, running the tests as arm64 again, and reports healthy. It put Keg empty on tap 1 from `curl` (2.3s). Docker needed the user added to the `docker` group.
   - `ss` showed `127.0.0.1:8787` and `127.0.0.1:10300` only. The laptop wasn't on the home network, so instead the Pi connected to both at its own LAN address, and both were refused at once.
   - Whisper (pinned digest, arm64) runs from `/opt/whisper`, next to Home Assistant's and Caddy's Compose files in `/opt`. The Wyoming integration found `faster-whisper`.
   - All six sentences in the docs matched as expected in Developer tools → Assist, including `date: yesterday`.
   - Typed into Assist: Keg ready on tap 1 (2.9s), and Drop Bear Draught from KegLand, sent and saved to the library (5.7s). KegLand's search found it from "drop bear draft".
   - Spoken, from the Android app: both keg states worked. Beer sentences failed with `tiny-int8`. Whisper wrote "to" for "with" and added "the" before KegLand, so the beer sentences now take both. `tiny-int8` also misheard the name, so the model is now `base-int8`, which hears better but still misses some unusual names. The user accepts that for now; `--initial-prompt` is the next thing to try.
   - Passing health checks were left out of the log, as Docker's check every 30s buried the requests.

## Not in this work

- Beer sources other than KegLand's search, choosing between several matches by voice, and asking for a library beer by name (the library has no names; see Follow-ups).
- Text pictures, laser changes, and anything else the web app does.
- Fixing Docker's bridge network on the Pi, text-to-speech, wake words or always-on microphones, and access from outside the house.
- Changes to the firmware, Caddy, the router, the VPN or the hotspot.

## Follow-ups

Each needs its own plan.

### A library beer by name

"Update tap 1 with Berlin Lager from the library": Berlin Lager isn't a KegLand beer, but it's in a tap's library from the web app.

- **Sending it** works with what the taps offer now. The service lists each tap's beers (`GET /library`), fetches the beer's own files (`GET /library/<id>.jpg` and `<id>.thumb.jpg`), draws the picture for the tap's screen, sends it (`POST /image`), and saves the same files to that tap's library (`POST /library`). The bytes are the library's own, so the ID stays the same and it never makes a second copy.
- **Finding it** needs names. A tap keeps only each beer's ID (its JPEG's CRC-32) and when it was last shown, so nothing links "Berlin Lager" to a picture. A name would be stored with each beer on the tap:
  - set without typing where possible: KegLand's product name when the service saves a beer, and in the web app the dropped file's name (`berlin-lager.png` gives "Berlin Lager");
  - changed in the web app's Library grid, for names like `IMG_1234` and for beers saved before names existed;
  - returned by `GET /library`, so the web app and the service read the same names;
  - not part of the ID, so renaming a beer doesn't make it a new one.
- **Matching** what Whisper heard to a name is lenient, so "berliner lager" finds "Berlin Lager".
- **Duplicates.** Names also catch the case this plan leaves: before saving a KegLand beer, the service can check whether a beer by that name is already in the library, as one saved from the web app would be.
- **Considered, not chosen:**
  - reading the label off the picture: text recognition is unreliable on stylised, curved labels at 400 x 400, and a vision model means a cloud service or a slow one on the Pi 4;
  - a list of names kept in the service only: the web app couldn't show or change it, and the two would drift apart;
  - a look-alike check before saving (comparing thumbnails block by block): it matches by looks, not identity, and the user left it out (2026-12-01).
- **Changes** the firmware (storing names, the library's API), the web app and the service.

## Checked as it's built

- **Fonts.** That `@napi-rs/canvas` registers WOFF2 fonts by family name, and applies weight 700 to the variable Roboto (step 2, which needs the user's approval of the PNGs).
- **Matching the web app.** That `@napi-rs/canvas` supports what `drawKegState()` and `drawImageInSquare()` use: `roundRect`, `letterSpacing`, `measureText()` bounding boxes, and `filter` (used by the blur background, which the service uses for the whole screen; `@napi-rs/canvas` supports `blur()`, checked in step 6). Also that the pictures match the web app's closely enough by eye (steps 2 and 6).
- **Image size.** Whether the Shopify CDN can be asked for a smaller image (a `width` parameter) to download less (step 5). Yes: the service asks for `width=800`, twice the square's size (see Facts, Picture size).
- **Home Assistant.** Step 9 checks:
  - how `rest_command` in Home Assistant 2026.11 passes its response to `intent_script`. As planned: `content` is the service's JSON read into a dictionary, and the slots reach the templates as the lists' values;
  - whether Assist (or the phone app) gives up before the 60s `rest_command` timeout. It waited for every answer (about 6s for a KegLand beer); nothing near 60s was tried;
  - the Whisper model size that's fast and accurate enough on the Pi: `base-int8`;
  - that `rhasspy/wyoming-whisper` publishes an arm64 build. It does.
