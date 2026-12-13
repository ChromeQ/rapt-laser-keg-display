# The voice service

Say "Update tap 1 with the kicked screen" to the Home Assistant app on a phone, and tap
1 shows Keg empty. Say "Update tap 1 with Sour Batch Kids from KegLand", and it shows
that beer, found on KegLand's website, and saves it to the tap's library. Say "Update
tap 1 to Berlin Lager from the library", and it shows a beer any tap has saved, found
by the name it was given in the web app. Say "Set tap 1 to 5.2%", and the beer on tap
1 shows its new ABV.

Home Assistant turns the speech into text and matches the sentence. Then it asks the
voice service, which runs in Docker on the same Raspberry Pi, to change the tap's
screen. The service draws the picture just as the web app does, sends it to the tap,
and answers with a sentence for Home Assistant to show or say. The code is in
`app/voice-service`, and its plans, [the service](plans/2026-12-voice-service.md),
[library names](plans/2026-12-library-names.md) and
[text lines](plans/2026-12-text-lines.md), explain how each part was decided.

```text
Phone: Home Assistant app, Assist (tapped, never always listening)
  │ speech
  ▼
Home Assistant on the Pi
  Whisper turns the speech into text
  a custom sentence matches it, such as "update tap {tap} with {beer} from KegLand"
  intent_script calls rest_command: POST http://127.0.0.1:8787/show, with the token
  ▼
The voice service on the Pi (Docker, listening on 127.0.0.1 only)
  keg state: asks the tap, draws with the web app's drawKegState
  beer: searches KegLand, fetches the picture, composes it as the web app does
  library beer: asks every tap's library, finds it by name, fetches its picture
  either beer: brings its lines of text from the library, and sets an ABV said
  ABV: finds the beer on the tap's screen, and changes the ABV in its lines
  POST /image to the tap, and POST /library for a beer
  answers with a sentence: "Sent Keg empty to Tap 1."
  ▼
The tap: http://davbar-tap1.local, found through the Pi's Avahi
```

The service only changes pictures. It doesn't understand sentences: Home Assistant's
own sentence matching does that, with no AI conversation agent.

## Keg states

"Keg empty" and "Keg ready", as in [the web app](web-app.md#keg-states):

1. The service asks the tap for its status. A tap with no laser on purpose takes the
   whole screen (400 x 600), any other the square (400 x 400), and the board's border
   is drawn for one or the other.
2. It picks a line from `config/keg-lines.json`, never the one the tap shows now for
   the same state. The tap keeps that line with its picture, so the service remembers
   nothing itself. The web app remembers its own last line in each browser.
3. It dates it now, or for "yesterday", midday the day before, as the web app's Today
   and Yesterday buttons do: "Kicked 9 Nov".
4. It draws it with the web app's own code and fonts, and sends it with how it was
   drawn, so the web app can draw it again for the other layout.

Keg states are never saved to the library.

## A beer from KegLand

1. **Search.** KegLand's own search (`/search/suggest.json`, as its search box uses),
   taking the top product with a picture. If there's none, nothing is sent.
2. **Picture.** Fetched from Shopify's CDN 800 pixels wide, twice the square, rather
   than the 2048 x 2048 original, and decoded with sharp.
3. **Composed** as the web app composes an image: whole and centred in the square
   (Fit). On a tap with no laser on purpose, the bands above and below are the picture
   itself, blurred, the web app's default there too.
4. **Lines.** The library's JPEG is made now, and every tap asked for its library. If
   one has the beer (its ID is that JPEG's CRC-32), it comes with its lines of text,
   and an ABV said is set in them (see [Lines and the ABV](#lines-and-the-abv)). If
   the tap's own library doesn't answer, nothing is sent.
5. **Sent** to the tap with its lines, and its library ID as the picture's source, as
   from the web app ([How the page drew it](display.md#how-the-page-drew-it)).
6. **Saved** to the tap's library, only once the picture was sent: the square as
   composed, as a JPEG of at most 70 KiB, and a 200 x 200 thumbnail, with the beer's
   name (see [Its name in the library](#its-name-in-the-library)) and its lines.

The JPEGs are made with fixed settings, so the same beer makes the same bytes, and the
tap, which names each beer by its JPEG's CRC-32, finds it already saved rather than
keeping a second copy. KegLand's pictures are square and fill the square, so the
library gets the same JPEG from a tap with a laser and one without.

A beer is still saved twice if:

- it was saved before from the web app, as a browser makes different JPEG bytes;
- KegLand changes its photo;
- an upgrade of sharp or `@napi-rs/canvas` changes the bytes. A test records the
  CRC-32 of a known picture's JPEG, so an upgrade that would do this fails it.

A second copy can be removed in the web app's Library: tick it, then Remove.

What's said for each library outcome:

| Library | Speech |
| --- | --- |
| saved | "Sent X to Tap 1, and saved it to its library as Y." |
| already saved | "Sent X to Tap 1. It was already in its library as Y." |
| full | "Sent X to Tap 1, but its library is full, so it wasn't saved." |
| failed | "Sent X to Tap 1, but it wasn't saved to its library: (reason)." |

X is the product's title as KegLand gives it, such as "Fresh3 - Sour Batch Kids - Sour
Ale (Fresh Wort Kit)". Y is the name the library knows the beer by, such as "Sour
Batch Kids", so it can be asked for from the library: its own name if it was already
there with one (below), otherwise the name it was saved with. "as Y" is left out when
Y is the title, or when the beer has no name.

### Its name in the library

A beer from KegLand is saved under its own name, taken from KegLand's title, so it can
be asked for from the library later:

1. The title is split at " - ".
2. The parts about the product rather than the beer are dropped: sizes and packaging
   (`15L`, `(1.7kg)`, `20L A-type Keg`), and "Fresh Wort Kit" or "All Grain Recipe
   Kit", whether a part of their own or in brackets.
3. For a Fresh3 kit, the name is the part after "Fresh3". Otherwise it's the parts
   left, joined with " - " again.

| KegLand's title | Saved as |
| --- | --- |
| Fresh3 - Drop Bear Draught - Pseudo Lager - Fresh Wort Kit | Drop Bear Draught |
| Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit) | Sour Batch Kids |
| Fresh3 - Lager Base Kit (Fresh Wort Kit) - 15L | Lager Base Kit |
| BoJak Brewing - Calypso Hazy IPA - 20L A-type Keg | BoJak Brewing - Calypso Hazy IPA |
| Black Rock Pilsner Blonde Beer Kit (1.7kg) | Black Rock Pilsner Blonde Beer Kit |

A name over 40 characters is cut at a word. The tap fills in the name of a copy it has
without one, but never renames one: asking KegLand again for a beer saved before there
were names names that copy, and a beer renamed in the web app keeps its new name.

## A beer from the library

1. **Libraries.** Every tap is asked for its library at once (`GET /library`, 5s
   each). A tap that doesn't answer is left out, unless it's the asked-for tap: then
   nothing is sent (see [Lines and the ABV](#lines-and-the-abv)).
2. **Found by name,** loosely (below), from the names given in the web app or saved
   with KegLand beers. A beer without a name can't be found.
3. **Picture.** Its JPEG and thumbnail are fetched from a tap that has it, the
   asked-for tap first, then the others (10s each), and its lines of text from the
   copy shown last (see [Lines and the ABV](#lines-and-the-abv)).
4. **Composed and sent** as a KegLand beer's: the square, or on a tap with no laser on
   purpose the whole screen, with the picture blurred above and below, and its lines
   over it, with an ABV said set in them.
5. **Saved** to the asked-for tap's library: the same JPEG and thumbnail, with the
   name and lines, so the beer keeps its ID and a tap that has it finds it already
   saved.

### Finding a beer by name

Names and what was said are compared as words: lower case, with accents and
punctuation taken off ("Scotty's" is "scottys"). A word said matches a word in a name
if it's the same or, for words of 4 letters or more, one letter different (added,
missing or changed), as speech-to-text gets names a little wrong. A name's score is how
many of the words said match it, with each word of the name matched once, exact
matches first: "lager lagerr lagers" matches Lager's one word once, so 1 of 3.

- The beer is the one with the highest score, if that's at least half the words said.
- Between names with the same score, one with more words matched exactly wins, then
  one whose every word was said, so "lager" finds a beer called Lager beside Berlin
  Lager.
- Names that still fit as well as each other are all said, for you to ask again with
  more of the name.
- A name on several taps, or on several copies of a beer, counts once, as its most
  recently shown copy.

| Said | Library | Found |
| --- | --- | --- |
| berlin lager | Berlin Lager, Drop Bear Draught | Berlin Lager |
| drop bear draft | Drop Bear Draught | Drop Bear Draught (2 of 3 words) |
| berlin lagr | Berlin Lager | Berlin Lager (one letter missing) |
| lager | Berlin Lager, Moon Dog - Lager | both, so neither is sent |
| hazy ipa | Berlin Lager | nothing |

What's said:

| Case | Speech |
| --- | --- |
| Sent | "Sent Berlin Lager to Tap 1." then the library outcome, as for KegLand |
| No name fits | "I couldn't find Berlin Lager in the library." |
| Several fit as well | "More than one beer fits Lager: Berlin Lager and Moon Dog Lager. Say more of its name." |
| No tap answered | "I couldn't reach any tap's library." |
| No tap that has it gave its picture | "Berlin Lager's picture couldn't be fetched from any tap, so nothing was sent to Tap 1." |
| Its lines couldn't be fetched | "Berlin Lager's lines of text couldn't be fetched, so nothing was sent to Tap 1." |

When more than four names fit, the first three are said, "and 3 more".

### KegLand's limits

KegLand's robots.txt allows its search. Its `agents.md` asks more of automated
requests: server-to-server agents should sign theirs (Web Bot Auth, with keys
published at a public HTTPS address), and prefer its own shopping tools (UCP/MCP),
whose search needs a published agent profile. The service doesn't do either. It makes
one search and fetches one picture per voice command, says what it is in its user
agent (`keg-display-voice-service/1.0 (home automation)`), and backs off when KegLand
answers 429.

A request that claims to be a browser gets Cloudflare's "Verifying your connection"
page instead of JSON, so the service never does.

If KegLand turns the service away, the beer command says so ("KegLand's search didn't
work, so nothing was sent to Tap 1.") and keg states still work. The way forward then
is KegLand's own route: its UCP search, with Web Bot Auth and the keys published
through Caddy.

### Fetching from KegLand safely

The service shares the Pi's network, so a request sent somewhere it shouldn't go could
reach Home Assistant on `127.0.0.1:8123`, the router or the taps. `src/safe-fetch.ts`
is the only way the service reaches the internet:

1. **Only two kinds of address:** `https://kegland.com.au/search/suggest.json`, and
   KegLand's folder on Shopify's CDN (`https://cdn.shopify.com/s/files/1/0667/3019/7248/`).
   https on port 443, an exact host name (never an IP address), and no user name or
   password.
2. **The address is checked inside the connection that uses it.** Node calls the
   request's own lookup while it opens the socket; it resolves the name, checks every
   address, and hands Node only addresses that passed. There's no second lookup, so
   DNS can't answer differently between the check and the connection.
3. **Only global unicast addresses,** by the IANA IPv4 and IPv6 Special-Purpose Address
   Registries as of 2026-12-01. One refused address refuses the whole answer.
   - IPv4: any address outside `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`,
     `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`,
     `192.31.196.0/24`, `192.52.193.0/24`, `192.88.99.0/24`, `192.168.0.0/16`,
     `192.175.48.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24` and
     `224.0.0.0/3`. A few of these are reachable from the internet (such as AS112),
     but refusing them costs nothing here.
   - IPv6: only inside `2000::/3` (global unicast), and outside `2001::/23`,
     `2001:db8::/32`, `3fff::/20` and `2002::/16`. That refuses `::`, `::1`,
     IPv4-compatible addresses, NAT64, unique local, link local and multicast.
   - IPv4-mapped IPv6 (`::ffff:0:0/96`) is judged by the IPv4 rule. An address with a
     zone ID (`fe80::1%eth0`), anything that isn't an address, and an empty answer are
     refused.
4. **TLS** must be valid for the name, so a device on the network can't pose as KegLand.
5. **Redirects** are followed by the service, at most 3, each checked as above.
6. **No proxies:** each request has its own connection, not Node's shared one, which is
   the one that can use `HTTPS_PROXY`.
7. **Limits:** the search has 8s and 256 KiB, the picture 12s and 8 MiB, and each only
   takes the types it asks for. sharp refuses a picture of more than 4096 x 4096 pixels.

The taps' addresses come only from `config/tap-*.json`; nothing in a request can change
one.

## Lines and the ABV

A beer's lines of text, such as its name or "5.2% ABV", are kept with it in each tap's
library, beside its picture ([the web app](web-app.md#lines-of-text)). The service
draws them with the web app's own code and fonts, crisp over the picture the tap
takes, and never on the library's JPEG, so a new ABV is still the same beer.

- **A beer from the library** comes with the lines it was last shown with: those of
  the copy shown last, as for its name, even none.
- **A beer from KegLand** comes with its lines too when it's already in a tap's
  library, found by its ID. A tap that doesn't answer is left out.
- **Either** is saved to the asked-for tap with its lines, replacing that copy's. If
  its lines can't be fetched, nothing is sent: the copy saved would have none, and so
  would the beer from then on. Lines are fetched only for a copy the library says has
  them, so their file missing (404) fails too.
- **The asked-for tap's own library must answer.** If it doesn't, nothing is sent
  ("Tap 1 didn't answer, so nothing was sent."): the service can't know the lines that
  tap keeps with the beer, and saving it would replace them with others, or none. The
  tap keeps its list in memory and always answers it, so this happens only when the
  tap can't be reached. A tap with no library, whose firmware is from before there was
  one (404), keeps no lines, so a beer is still sent to it.
- **An ABV said with a beer** ("update tap 1 to Berlin Lager from the library at
  5.2%") goes in its ABV line, the first line with a number and `%` in it, keeping the
  rest of that line ("ABV 4.8%" becomes "ABV 5.2%") and its look. With no ABV line,
  "5.2% ABV" is added at the bottom centre, bold, Auto with an Auto outline (black
  outlined white on a light picture, white outlined black on a dark one; see
  [the web app](web-app.md#lines-of-text)), or just above a line already at the
  bottom.
- **Changing the ABV** of the beer on a tap ("set tap 1 to 5.2%"): the
  service asks the tap for its status and library, and finds the beer on its screen as
  the web app's "Edit the picture on the tap" does: the beer whose library ID the
  picture was sent with ([How the page drew it](display.md#how-the-page-drew-it)). It
  fetches that beer's picture, thumbnail and lines from the tap, sets the ABV, sends it
  drawn for the tap's layout, and saves the lines with the beer, which marks it shown
  again. Anything else on the screen, such as text, a keg state, or a picture that
  doesn't name a beer the tap's library has, changes nothing. On a tap with no laser on
  purpose, the bands are drawn again as the service draws them, the picture blurred,
  whatever the web app gave them.

Spoken ABVs are read as Whisper writes them: "5.2%", "5.2 percent", "5,2", "5 point
2", "five point two percent", "four and a half" (and its quarters), with "ABV",
"A.B.V." or "alcohol" after it or not. From 0 to 20%, rounded to one decimal, and
always shown and said with one ("5.0%").

| Case | Speech |
| --- | --- |
| A beer sent with an ABV line | "Sent Berlin Lager, 5.2% ABV, to Tap 1, and saved it to its library." |
| ABV changed | "Berlin Lager on Tap 1 is now 5.2% ABV." (for a beer with no name, "The beer on Tap 1…") |
| ABV changed, but not kept | "Berlin Lager on Tap 1 is now 5.2% ABV, but the new ABV wasn't kept in its library: (reason)." |
| The ABV can't be read, or is over 20% | "I couldn't make an ABV of fifty-two, so nothing was sent to Tap 1." |
| No library beer on the tap | "Tap 1 isn't showing a beer from its library, so its ABV wasn't changed." |

Anything more than the ABV, such as moving a line or another colour, is for the web
app.

## The API

The service listens on `127.0.0.1:8787` only, for Home Assistant on the same Pi.

`GET /health` answers `{"ok":true}`, with no token. Docker's health check uses it.

`POST /show` needs `Authorization: Bearer <token>`, `Content-Type: application/json`,
and a body of at most 4 KiB. A keg state:

```json
{ "tap": "tap1", "action": "keg-state", "state": "empty", "date": "yesterday" }
```

- `tap`: a configured tap's ID, `tap1` to `tap3`.
- `state`: `empty` or `ready`.
- `date`: `today` or `yesterday`, or left out for today.

A beer:

```json
{ "tap": "tap1", "action": "beer", "source": "kegland", "query": "sour batch kids" }
```

- `source`: `kegland`, the only one.
- `query`: 2 to 60 letters, digits and spaces, with `' & - .` allowed, once tidied:
  curly apostrophes made straight, spaces run together, and the punctuation
  speech-to-text puts at the end ("Sour Batch Kids.") taken off.

A beer from the library, with `query` as for a beer:

```json
{ "tap": "tap1", "action": "library", "query": "berlin lager" }
```

Both kinds of beer take `abv`: the ABV as said, at most 40 characters, such as
`"5.2%"` or `"five point two percent"`, or empty or left out for none. The service
reads it ([Lines and the ABV](#lines-and-the-abv)), so one it can't read is an answer
to say (`abv_not_understood`), not a mistake in the request.

A new ABV for the beer on a tap's screen, with `abv` as above but needed:

```json
{ "tap": "tap1", "action": "abv", "abv": "5.2%" }
```

Home Assistant sends a slot that reads as a number, such as `5.2` or a beer called
"1664", as a JSON number, so `abv` and `query` take one, as text. Any other field is
refused. An answer that sent the picture:

```json
{
  "ok": true,
  "speech": "Sent Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit) to Tap 1, and saved it to its library as Sour Batch Kids.",
  "tap": "tap1",
  "display": "sent",
  "product": { "title": "Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit)" },
  "library": { "outcome": "saved" }
}
```

`product` and `library` are `null` for a keg state. For a library beer, `product.title`
is its name in the library, and for a new ABV, the beer's name (`null` if it has
none). `library.outcome` is `saved`,
`already-saved`, `full` or `failed`, with a `message` for the last two. It says "sent",
not "showing": the tap answers before it redraws, about 22s later.

Anything Home Assistant should say is a 200, `{ "ok": false, "code": "...", "speech":
"..." }`, so it always has a sentence to say. Mistakes in the request or the setup are
4xx, `{ "ok": false, "code": "...", "message": "..." }`, naming the field that's wrong
but never repeating its value.

| Status | Code | When |
| --- | --- | --- |
| 200 | `tap_unreachable` | The tap didn't answer in time |
| 200 | `tap_busy` | Another request for that tap is still running |
| 200 | `tap_refused` | The tap answered with an error (its reason is said if it turned the picture down) |
| 200 | `beer_not_found` | KegLand found no product with a picture |
| 200 | `source_busy` | KegLand answered 429 |
| 200 | `source_failed` | KegLand's search or picture failed, or a library picture couldn't be read |
| 200 | `not_in_library` | No name in the library fits what was said |
| 200 | `several_in_library` | More than one name fits as well as each other |
| 200 | `library_unreachable` | No tap's library answered, no tap that has the beer gave its picture, or its lines couldn't be fetched |
| 200 | `abv_not_understood` | The ABV said can't be read, or is over 20% |
| 200 | `no_beer_on_tap` | The tap isn't showing a beer from its library, so there's no ABV to change |
| 200 | `timed_out` | The request's deadline passed before the picture was sent |
| 400 | `invalid_request` | Malformed JSON, a missing or unknown field, or a value not allowed |
| 401 | `unauthorized` | No token, or the wrong one |
| 404 | `not_found` | Unknown path |
| 405 | `method_not_allowed` | Wrong method for the path |
| 413 | `too_large` | A body over 4 KiB |
| 415 | `unsupported_media_type` | Not `application/json` |
| 500 | `internal` | Anything unexpected; the details go only to the log |

### Time limits

Each request has 45s from when it arrives, and each step has its own limit too: the
tap's status 5s, KegLand's search 8s, the picture 12s, sending it to the tap 15s, and
saving to the library 15s. For a library beer, the libraries take 5s, all at once, and
its picture and thumbnail 10s each from each tap tried. A KegLand beer asks the
libraries too, for its lines, and a beer's lines take 5s. A keg state takes at most
20s.
Home Assistant waits 60s.

- If the deadline passes before the picture is sent: "That took too long, so nothing
  was sent to Tap 1."
- While the tap hasn't yet confirmed the picture: "Tap 1 didn't confirm the picture in
  time. It may still show it."
- While saving to the library: the picture was sent, and the library save failed
  because "it ran out of time".

### One request per tap

A second request for a tap whose request is still running is turned down straight
away ("Tap 1 is still busy with the last request, so nothing was sent."). Requests for
different taps run side by side. A tap is free again however its request ends, by the
deadline at the latest, even if Home Assistant stopped waiting.

### The token

The service won't start without `VOICE_SERVICE_TOKEN`, at least 32 characters with no
spaces (`openssl rand -hex 32`). It compares tokens as SHA-256 digests, in constant
time, and answers a missing token and a wrong one the same way. The log has one line
per request (method, path, status, time taken, and for a command its tap, action and
outcome), never headers or bodies, so never the token, nor the beer asked for. A health check that passes
gets no line, as Docker asks every 30s.

The taps themselves have no authentication: the token protects the service, nothing
more.

## Running it on a laptop

From `app/`, with the laptop on the taps' network:

```bash
pnpm --dir voice-service dev:show --tap tap1 --keg empty
pnpm --dir voice-service dev:show --tap tap2 --keg ready --date yesterday
pnpm --dir voice-service dev:show --tap tap1 --beer "sour batch kids"
pnpm --dir voice-service dev:show --tap tap1 --library "berlin lager"
pnpm --dir voice-service dev:show --tap tap1 --library "berlin lager" --abv "5.2 percent"
pnpm --dir voice-service dev:show --tap tap1 --abv 5.2
```

`dev:show` sends a command straight to a tap, as Home Assistant's request would, with
its arguments checked the same way. It changes the tap's picture, and saves a beer to
its library. `--abv` beside `--beer` or `--library` sets the beer's ABV as it's sent;
on its own, it changes the ABV of the beer on the tap's screen.

```bash
pnpm --dir voice-service dev:library
pnpm --dir voice-service dev:library berlin lager
```

`dev:library` lists every tap's beers with their names, as the words they're matched
by, and with a name, what a library request would find, without sending anything.

```bash
pnpm --dir voice-service dev:search sour batch kids
```

`dev:search` searches KegLand and composes the beer without touching a tap. It writes
the pictures to `voice-service/out/` (ignored by Git): the square and the whole
screen, each as composed and in the panel's six colours, and the library's JPEG and
thumbnail. It's handy for trying names as speech-to-text might write them. Each run is
one search and one picture from KegLand, so it's not for loops.

To run the service itself, put a token in `voice-service/.env` (ignored by Git):

```bash
printf 'VOICE_SERVICE_TOKEN=%s\n' "$(openssl rand -hex 32)" > voice-service/.env
pnpm --dir voice-service dev
```

Then, from another terminal:

```bash
source voice-service/.env
curl -sS -X POST http://127.0.0.1:8787/show -H "Authorization: Bearer $VOICE_SERVICE_TOKEN" \
  -H 'Content-Type: application/json' -d '{"tap":"tap1","action":"keg-state","state":"ready"}'
```

Other commands: `samples` draws both keg states at both sizes to `out/`, to compare
with the web app's; `bundle` builds `dist/`, as the image does.

The settings, all but the token optional: `VOICE_SERVICE_TOKEN`, `PORT` (default
`8787`), `DAVBAR_CONFIG_DIR` (the tap profiles and `keg-lines.json`; default the repo's
`config/`) and `DAVBAR_FONTS_DIR` (default the web app's fonts). It always listens on
`127.0.0.1`: that isn't a setting, so nothing in its environment can open it to the
network.

## On the Pi

The service runs in Docker, built on the Pi from a clone of the repo, next to Home
Assistant, Whisper and Caddy, which run from the same clone ([the Pi](../pi/README.md)).
`app/voice-service/compose.yaml` runs it:

- on the Pi's own network, to reach the taps and KegLand, listening on `127.0.0.1`
  only, so nothing else on the network can reach it;
- with the Pi's Avahi socket, for the taps' `.local` names;
- as a non-root user, read-only, with no capabilities;
- restarting unless stopped, with a small log (3 files of 1 MB) for the SD card.

The image (`app/voice-service/Dockerfile`, built from the repo root) installs, tests
and bundles the service, then keeps only the bundle, sharp, `@napi-rs/canvas`, the
fonts, the tap profiles and the keg lines. Nothing else from the repo goes in, and
never `config/secrets.json` (`Dockerfile.dockerignore`).

### Setting it up

1. Clone the repo. It's public, so this needs no key or login:

   ```bash
   git clone https://github.com/ChromeQ/rapt-laser-keg-display.git ~/dev/davbar
   ```

2. Run the Pi's setup script, `sudo pi/setup.sh` from the clone
   ([Setting up a Pi](../pi/README.md#setting-up-a-pi)). Among the rest, it installs
   Docker and adds you to the `docker` group, from your next login. It makes
   `voice-service.env` from the example, readable only by you, with a token, and gives
   Home Assistant the same token ([The actions](#the-actions)). Then it builds and
   starts the service, and waits until it's healthy. `voice-service.env` is ignored by
   Git.

To see it's running, from `app/voice-service`:

```bash
docker compose ps
curl -sS http://127.0.0.1:8787/health
```

`docker compose ps` shows it as healthy once its health check has passed.

To check it draws, with no tap or network involved:

```bash
docker compose run --rm -T voice-service node dist/draw.js empty > /tmp/keg-empty.png
```

`draw.js` takes `empty` or `ready`, then `square` (the default) or `whole`, and writes
the picture in the panel's six colours to its output. `-T` keeps that a plain file
rather than a terminal, which `draw.js` refuses to write a picture to.

To see it's only listening on the Pi itself, `sudo ss -ltnp` shows `127.0.0.1:8787`,
never `0.0.0.0`, `*`, `[::]` or the Pi's network address. On the Pi, asking for it at
the Pi's own network address (`hostname -I` lists them) must be refused at once:

```bash
curl -sS --max-time 5 http://<the Pi's address>:8787/health
```

To put Keg empty on tap 1 from the Pi, with the token read from the env file rather
than typed:

```bash
curl -sS http://127.0.0.1:8787/show -H "Authorization: Bearer $(sed -n 's/^VOICE_SERVICE_TOKEN=//p' voice-service.env)" -H 'Content-Type: application/json' -d '{"tap":"tap1","action":"keg-state","state":"empty"}'
```

### Updating it

```bash
git pull
docker compose up --build --detach
```

The image is built from `app/voice-service`, the web app's code it shares (for
drawing lines and keg states, in `app/web`), `app/spectra6` and `config/`, so a change
to any of them means building it again: a change to how lines are drawn, say, or to
`config/keg-lines.json`, which also means uploading the web app to the taps again. A
reboot doesn't build it: Docker starts the image built last.
`docker compose logs --follow` shows the log.

The base image's tag (`node:26-trixie-slim`) moves, so each build takes the newest
Node 26 and Debian fixes.

## Home Assistant

Home Assistant needs speech-to-text, then the sentences, then the request. Each part
can be tested before the next: typing a sentence into Assist tests everything except
speech.

### Whisper

Whisper turns speech into text. It runs in Docker too, and Home Assistant's Wyoming
integration talks to it. Its compose file is
[`pi/whisper/compose.yaml`](../pi/whisper/compose.yaml), and the Pi's setup script
starts it ([the Pi](../pi/README.md#setting-up-a-pi)).

- The image runs wyoming-faster-whisper 3.x through its `docker_run.sh`, which adds
  `--uri tcp://0.0.0.0:10300` and then the container's arguments, so this later `--uri`
  wins: `sudo ss -ltnp` shows `127.0.0.1:10300`. The image has its own health check.
- It downloads its model to `/data` the first time, so it needs host networking, as
  the Pi's bridge network can't download anything.
- `base-int8`, chosen on the Pi. `tiny-int8` is faster but misheard beer sentences
  ("Update Tap on Dropbedraft from Kigland"). `base-int8` hears them better, though an
  unusual name can still come out wrong; KegLand's search copes with small spelling
  mistakes ("drop bare draft" finds Drop Bear Draught). If names are still misheard,
  the server's `--initial-prompt` takes example text that steers its spelling, such as
  "Update tap one with Drop Bear Draught from KegLand.", at no cost in speed.
- The image is pinned by its digest (both arm64 and amd64, checked 2026-12-02). For a
  newer one, `docker buildx imagetools inspect rhasspy/wyoming-whisper:latest` shows the
  current digest.

Then in Home Assistant: Settings > Devices & services > Add Integration > Wyoming
Protocol, with host `127.0.0.1` and port `10300`. It finds `faster-whisper`, with one
speech-to-text entity. `127.0.0.1` reaches Whisper because Home Assistant also uses
the Pi's own network.

### The Assist pipeline

Settings > Voice assistants: the Home Assistant assistant, with Home Assistant's own
conversation agent, `faster-whisper` for speech-to-text, and no text-to-speech at
first (the phone shows the answer). Make it the preferred one, or pick it in the
phone app's Assist.

The assistant's ⋮ menu > Debug lists recent runs: what Whisper heard, the intent it
matched, and the reply, with the recording to play back. It's where to look when a
spoken sentence doesn't work.

### The sentences

[`pi/home-assistant/custom_sentences/en/davbar.yaml`](../pi/home-assistant/custom_sentences/en/davbar.yaml),
which Home Assistant reads from the Pi's clone, mounted into its configuration folder
([the Pi](../pi/README.md)). Four intents: `DavbarKegState` for a keg state, today
or yesterday, `DavbarBeer` for a beer from KegLand, `DavbarLibraryBeer` for a beer
from the library, each beer with "at {abv}" after it or not, and `DavbarAbv` for a new
ABV for the beer on a tap ("set tap 1 to 5.2%", "set the ABV on tap 1 to 5.2%", "set
tap 1 ABV to 5.2", "tap 1 is 5.2% ABV"). The `tap` list turns "1" or "one" into
`tap1`, and `keg_state` turns "kicked", "died" or "keg empty" into `empty`, and
"cleaned" or "keg ready" into `ready`. `beer` and `abv` are wildcards: any words, read
by the service. `abv_number` is a range, 0 to 100 in tenths, as digits ("5.2", "5,2")
or words ("five point two"); above 20 still matches, so the service can say it isn't
an ABV. The `abv_word` rule is "ABV" as Whisper may write it ("ABV", "A B V",
"A.B.V.") or "alcohol".

The intents can't be confused: every beer sentence ends "from KegLand" or "from the
library", or that and "at {abv}", and only those and the ABV sentences have
wildcards, while keg-state sentences match only a whole sentence of known words. So
"update tap 1 with Ready Set Go from KegLand" is a beer, though "ready" is a keg
state. Every ABV sentence has the ABV word in it, which no other sentence has, or is
"set tap 1 to" and just a number, "%", "percent" and the ABV word optional. That one
takes `abv_number`, not the `abv` wildcard: among the sentences that match, Home
Assistant picks the one with the fewest wildcards, so "set tap 1 to {abv}" would take
"set tap 1 to Sour Batch Kids from KegLand at 5%" from the beer sentence, which has
two. So it doesn't take "5.25" or "four and a half"; "set tap 1 ABV to four and a
half" does. Wildcards are greedy, so a sentence must keep its words around each one.

Beer sentences take "to" as well as "with", and "the" before KegLand, as Whisper wrote
them that way ("Update Tap 1 to drop a bear draft from the Kegland."). The `kegland`
rule is KegLand as Whisper writes it: "Kegland", or often "Kigland", either as one
word or two. In every sentence, "tap" is the `tap_word` rule: "tap", or "tab", as
Whisper often hears it, and either with an s; a beer called "Tab Cola" still comes
through whole. Speech-to-text may also write numbers in ways the `tap` list doesn't
have, such as "to" or "too" for two, or "on" for one. Add one only after testing it,
as some could clash with other words.

After changing the sentences (on the Pi, a `git pull`), Developer tools > Actions >
Conversation: Reload loads them, with no restart.

### The actions

[`pi/home-assistant/packages/davbar.yaml`](../pi/home-assistant/packages/davbar.yaml):
`rest_command.davbar_show`, which posts a request to the service with the token, and an
`intent_script` for each intent, which builds the request from the sentence's slots and
says the service's answer. Home Assistant reads it from the Pi's clone as a package,
which its `configuration.yaml` asks for ([the Pi](../pi/README.md#setting-up-a-pi)).
After changing it, Developer tools > YAML > Check configuration, then Restart: it's
read only when Home Assistant starts.

The token stays on the Pi, in Home Assistant's `secrets.yaml`, the same as in the
Pi's `voice-service.env`:

```yaml
davbar_voice_service_authorization: "Bearer <the token>"
```

The Pi's setup script ([Setting up a Pi](../pi/README.md#setting-up-a-pi)) adds that
line, without the token ever showing. If `secrets.yaml` already has one, as in a
restored Home Assistant, it gives that token to the voice service instead.

- The request is built as a dictionary and turned into JSON (`to_json`), so a beer's
  name with an apostrophe can't break it.
- The beer actions pass `abv` as `{{ abv | default('') }}`: empty when no ABV was
  said. A slot that reads as a number, such as "5.2" or the `abv_number` range's
  5.2, reaches the service as a JSON number, which it takes.
- `rest_command` gives back the answer as `content`, with its `status`; the service
  answers 200 with a sentence for anything Home Assistant should say. A 4xx is a
  mistake in this setup, such as the wrong token, and shows in Home Assistant's log.
- The speech waits for the service's answer, as `intent_script` waits for its action
  unless it's told not to.

### Testing the sentences

Developer tools > Assist shows which intent and slots a typed sentence matches,
without running anything. Each of these should match as shown:

| Sentence | Intent | Slots |
| --- | --- | --- |
| update tap one with the kicked screen | DavbarKegState | tap1, empty |
| show the keg ready screen on tap 2 | DavbarKegState | tap2, ready |
| tap 3 kicked yesterday | DavbarKegState | tap3, empty, yesterday |
| tap two just kicked | DavbarKegState | tap2, empty |
| tap 2 kicked it | DavbarKegState | tap2, empty |
| tap two just died | DavbarKegState | tap2, empty |
| update tap two with sour batch kids from kegland | DavbarBeer | tap2, "sour batch kids" |
| update tap 1 with Ready Set Go from KegLand | DavbarBeer | tap1, "Ready Set Go" |
| put 2 Hearted from KegLand on tap 3 | DavbarBeer | tap3, "2 Hearted" |
| Update Tap 1 to drop a bear draft from the Kegland. | DavbarBeer | tap1, "drop a bear draft" |
| update tap 1 to berlin lager from the library | DavbarLibraryBeer | tap1, "berlin lager" |
| put Sour Batch Kids from library on tap 2 | DavbarLibraryBeer | tap2, "Sour Batch Kids" |
| update tap 1 with berlin lager from the library at 5.2% | DavbarLibraryBeer | tap1, "berlin lager", "5.2%" |
| put Sour Batch Kids from the KegLand on tap 3 at 4.8%. | DavbarBeer | tap3, "Sour Batch Kids", "4.8%" |
| Update tap 3 with Sour Batch Kids from Kigland at 4.2%. | DavbarBeer | tap3, "Sour Batch Kids", "4.2%" |
| show sour batch kids from keg land on tap 2 | DavbarBeer | tap2, "sour batch kids" |
| Update tab 3 to Berlin Lager from the library. | DavbarLibraryBeer | tap3, "Berlin Lager" |
| Tab 2 just kicked. | DavbarKegState | tap2, empty |
| Set tap 3 to 5%. | DavbarAbv | tap3, 5 |
| set tap 1 to 5.2 percent ABV | DavbarAbv | tap1, 5.2 |
| change tap two to five point two | DavbarAbv | tap2, 5.2 |
| set tap 1 to ready | DavbarKegState | tap1, ready |
| update tap 1 to Sour Batch Kids from KegLand at 5% | DavbarBeer | tap1, "Sour Batch Kids", "5%" |
| Set the ABV on tap 1 to 5.2%. | DavbarAbv | tap1, "5.2%" |
| change the a b v of tap two to five point two percent | DavbarAbv | tap2, "five point two percent" |
| Update the A.B.V. for tap 3 to 4.8 percent. | DavbarAbv | tap3, "4.8 percent" |
| set tap 1 ABV to 5.2 | DavbarAbv | tap1, "5.2" |
| Tap 1 is 5.2% ABV. | DavbarAbv | tap1, "5.2%" |
| tap one is now five point two percent alcohol | DavbarAbv | tap1, "five point two percent" |

The top `slots` section shows the words as typed ("3", "kicked"); `details` shows each
slot's `value` ("tap3", "empty"), which is what the templates get.

Then type each into Assist to run it, and finally say them to the phone.

Checked on the Pi with Home Assistant 2026.11 (2026-12-02):

- a sentence's fixed `slots:` sets `date` to `yesterday`;
- the slots reach the templates by name, as the lists' values (`tap1`, not "1");
- `rest_command` reads the service's JSON into a dictionary, so `content['speech']`
  works;
- typed and spoken, Assist on the phone and in the browser waited for every answer: a
  keg state in about 3s, a beer from KegLand in about 6s. Nothing near the 60s limit
  was tried.

## Limits

- One beer per search: the top product with a picture, with no way to choose between
  matches by voice.
- A saved beer can be asked for only once it has a name, given in the web app's
  Library, or saved with a KegLand beer. When several names fit, the answer says them,
  and you ask again with more of the name.
- Your own beer names may be unusual words for Whisper; `dev:library` shows what a name
  finds, and Whisper's `--initial-prompt` can list them if they're misheard.
- KegLand could turn the service away (see KegLand's limits); keg states don't need it.
- Only a beer's ABV can be changed by voice; anything else about its lines of text is
  for the web app.
- A tap that's switched off is left out of the libraries. If it has the copy of a beer
  shown last, the beer comes with the lines of the copy shown before it, or none, and
  is saved with those. Its ABV can be said again ("set tap 1 to 5.2%"), or its lines
  put right in the web app.
- The taps redraw about 22s after the service says "sent".
- Speech-to-text may mishear beer names; `dev:search` shows what a name finds.
