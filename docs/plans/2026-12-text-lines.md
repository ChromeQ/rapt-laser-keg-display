# Text lines plan

Done: every check passed on tap 3 and the Pi, and a second review found nothing more
(2026-12-08); merged into master through pull request #10. This plan isn't edited
again: fixes go in the docs (`docs/`), and anything in "Not in this work" gets its own
plan when picked up.

Branch `feature/text-lines`. Each step is checked, committed and pushed, then the next
starts; you check the whole feature at the end, on tap 3.

## Goal

A beer's picture, such as KegLand's Sour Batch Kids or the Berlin Lager made in the web
app, has no ABV, and pub decals usually show one. So:

- the web app writes lines of text over a beer's picture: as many as you like, each
  with its own words, font, size, colour and outline, at the left, centre or right,
  anywhere from top to bottom. "Berlin" above the picture and "Lager" below it are two
  lines;
- "Add ABV" adds a line in a set style, which voice uses too;
- by voice, "Set the ABV on tap 1 to 5.2%" changes the ABV of the beer on tap 1, and
  "...from the library at 5.2%" or "...from KegLand at 5.2%" sets it as the beer is
  shown.

## Decisions (2026-12-06)

- **Not part of the beer.** A beer's ID is its JPEG's CRC-32, and the JPEG never has the
  lines on it, so a 5% and a 5.2% Sour Batch Kids are one beer. The lines are kept
  beside it in the library.
- **They come back with the beer.** A beer shows with the lines it was last shown
  with, last batch's ABV included, whether it's picked in the web app or asked for by
  voice from the library or KegLand. The web app shows them before anything is sent;
  by voice, the answer says the ABV ("Sent Berlin Lager, 5.2% ABV, to Tap 1."), and
  "Set the ABV on tap 1 to 4.9" fixes it.
- **The ABV line.** Bottom centre, "5.2% ABV": Roboto Bold, black with a white outline,
  which reads on KegLand's white backgrounds and on dark pictures. Always one decimal
  ("5.0% ABV"). Changed at your review: Auto with an Auto outline, black outlined white
  on a light picture and white outlined black on a dark one (see Web app, step 3).
- **Lines, not boxes** (your message of 2026-12-06): add a line, and another; each is
  one line of text, placed left, centre or right, and freely up and down; any line can
  be deleted.
- **Only the screen's six colours.** Any other colour is drawn as a pattern of dots,
  which breaks up thin letters. A line is drawn in one of the six, with no dots at its
  edges, so it's as sharp as the strip's numbers. An outline in another of the six
  keeps it readable on any picture. Changed at your checks: any colour too, mixed in
  dots inside crisp edges (see One Compose mode).
- **Only the fonts built into the app:** Roboto (regular or bold) and Permanent Marker.
  The voice service draws lines again (an ABV change, a beer from the library), and it
  has only those. Text mode's Georgia, Arial, Verdana and Courier New are the
  browser's own, missing on the Pi and on most phones. From your checks, Gelasio and
  Cousine were added, for lines and text mode both (see below).

## Design

### A line

| Part | Rule |
| --- | --- |
| Text | 1 to 40 characters, spaces at either end kept and counted (from your checks, 2026-12-08: they move the line from its side), on one line, and something other than spaces. Only characters its font has (Roboto, Gelasio and Cousine: Latin-1 and common punctuation; Permanent Marker: plain ASCII and curly quotes, as the keg lines). |
| Across | `left`, `centre` or `right`, 8px in from the case's window. |
| Up and down | 0 (top) to 1 (bottom) of what the window shows: at 0 the line's top is at the top, 8px in; at 1 its bottom is at the bottom; between, in proportion. So a line keeps its place on a tap with no laser, where the picture is the whole screen and the top and bottom are the bands. |
| Size | 12 to 120px. |
| Font | Roboto, Gelasio, Cousine or Permanent Marker. |
| Bold | All but Permanent Marker. |
| Colour | black, white, red, yellow, green or blue, or `auto` (added at your review): black on a light picture, white on a dark one; or any other as `#rrggbb` (added at your checks), mixed from the six in dots inside the letters. A colour picked that is one of the six is kept by its name. |
| Outline | none, one of the six, `auto` (the other way round) or `#rrggbb`, about a twelfth of the size wide (at least 2px). |

A beer has any number of lines, up to what fits in 4 KB as JSON (about 25), more than
the screen holds. They're drawn in order, so a later line goes over an earlier one.

A line is drawn crisp: its letters and outline are worked out at full strength, then
put over the picture after its six colours are chosen, so the picture's dots stop at
the letters' edges.

### The ABV

- **The ABV line** is the first line with a number and `%` in it ("5.2% ABV", "ABV 5%",
  "Alc 4.8 %").
- **Setting it** replaces that number and `%` with the new one ("5.2%"), keeping the
  rest of the line and its look. With no ABV line, the ABV line above is added, at
  the bottom, or just above a line that's already there, such as "Lager" (found while
  checking step 3: by voice there'd be no way to move it).
- **Spoken ABVs** are read as Whisper writes them: "5.2%", "5.2 percent", "5.2", "5
  point 2", "five point two percent", "4 and a half", "5,2". 0 to 20%, rounded to one
  decimal.

### Firmware

- **`<id>.lines`** in the library folder: the beer's lines as JSON, kept unread (at most
  4 KB, UTF-8, one line, starting `[` and ending `]`). No file means no lines. The
  startup tidy keeps these files, and removing a beer removes its lines. The rules
  stay in `lib/BeerLibrary`, with laptop tests.
- **`GET /library`.** Each beer gets `lines`: true when it has some. The lines
  themselves aren't listed, as that would mean opening a file per beer.
- **`GET /library/<id>.lines`** gives them.
- **`POST /library`.** Takes an optional text part, `lines`, beside `name`: the beer's
  lines replace this copy's, `[]` taking them away. Left out, the copy keeps its own,
  so a page from before lines can't wipe them. Lines that break the rules are turned
  away (400) before the picture is saved.
- **Log:** "beer saved" or "beer shown again" says "with lines" when it has some.

### Web app

- **Image mode, Lines.** Under the image's settings: "Add a line" and "Add ABV". A new
  line goes in the first free place of the top, the bottom and the middle, so
  "Berlin" then "Lager" go above and below. Each line has its text
  field, Delete, and its settings: Left / Centre / Right, an Up–down slider (snapping
  to top, middle and bottom), Size, Font, Bold, Colour and Outline (six swatches each,
  outline also None). The keg boards have none.
- **On the picture.** Compose draws the lines over the image, and dragging a line moves
  it up or down (and dragging elsewhere still moves the image). On a tap with no laser,
  Compose shows the square only, so a line in the bands shows in the preview. (Changed
  from your checks: Compose shows the whole screen there, see "Compose's whole screen
  with no laser".)
- **The preview** shows them as the tap will, crisp.
- **Saving.** Upload to display sends the picture with its lines on it, then saves the
  beer to the library without them, and its lines beside it (`lines`, always sent, so
  `[]` takes old ones away).
- **Loading.** A beer from the library comes with the lines of its copy shown last (the
  same rule as its name). "Edit the picture on the tap" brings back the beer's lines
  from this tap's copy. Any other picture (a file, an address, a paste) starts with
  none; resetting image mode clears them.
- Another layout (a laser chosen or taken away) with nothing in Compose doesn't redraw
  the beer, as now.

### Voice service

- **A beer from the library** comes with its lines, from the copy shown last, and the
  save keeps them with the asked-for tap's copy.
- **A beer from KegLand** comes with its lines too, when it's already in a library: the
  service makes the JPEG before sending, works out its ID (CRC-32), and asks every tap
  for its library, as for a library beer. A tap that doesn't answer is left out.
- **A beer whose lines can't be fetched** isn't sent (`library_unreachable`), as the
  copy saved would then have none, and so would the beer from then on.
- **Nor is a beer sent to a tap whose own library doesn't answer** (added at your
  review): its lines for the beer aren't known, and saving would replace them. A tap
  with no library (404) has none to lose, so it still gets the beer.
- **`abv`**, a new optional field of both, sets the ABV before the picture is drawn.
- **Changing the ABV,** a new request, `{tap, action: "abv", abv}`:
  1. Asks the tap for its status and library, and finds the beer on its screen as "Edit
     the picture on the tap" does: by the library ID its picture was sent with, since
     the review (bfd148e); at first, the beer shown last since the picture was sent.
  2. Fetches its picture, thumbnail and lines from that tap, sets the ABV, draws it for
     the tap's layout, sends it, and saves the lines.
- **Answers,** beside those there are now:

  | Case | Code | Speech |
  | --- | --- | --- |
  | ABV changed | (none) | "Berlin Lager on Tap 1 is now 5.2% ABV." |
  | A beer sent with an ABV line | (none) | "Sent Berlin Lager, 5.2% ABV, to Tap 1, and saved it to its library." |
  | The ABV can't be read, or is over 20% | `abv_not_understood` | "I couldn't make an ABV of fifty-two, so nothing was sent to Tap 1." |
  | No library beer on the tap | `no_beer_on_tap` | "Tap 1 isn't showing a beer from its library, so its ABV wasn't changed." |

- **`dev:show --abv 5.2`** changes the ABV of the beer on a tap, and `--abv` beside
  `--beer` or `--library` sets it as the beer is sent.

### Home Assistant

A fourth intent, `DavbarAbv`, and "at {abv}" after a beer's sentences:

- "(set|update|change) the ABV (on|of|for) tap {tap} to {abv}"
- "(set|update|change) tap {tap} ABV to {abv}"
- "tap {tap} is {abv} ABV"
- "(set|update|change) tap {tap} to {abv_number}", "%", "percent" and "ABV" optional,
  with `abv_number` a range of numbers (added at your review: "set tap 3 to 5%")
- "(update|set) tap {tap} (with|to) {beer} from [the] library at {abv}", and the same
  for KegLand and the "(show|put) {beer} from..." sentences.

"ABV" also matches "A B V" and "alcohol". `{abv}` is a wildcard, read by the service.
Each `intent_script` passes `abv`, empty when not said. Checked with Home Assistant's
matcher (hassil) on the laptop before the Pi.

## Steps

1. **Firmware: lines in the library.** `<id>.lines`, `lines` in `GET /library` and
   `POST /library`, the route, removing, the startup tidy, laptop tests. Check: the
   tests pass; I upload it to tap 3, then with `curl` save a made-up beer with lines,
   read them back, replace them, take them away, check they survive a restart and go
   when the beer is removed, then remove the beer.

   Done 2026-12-06:
   - All 109 laptop tests pass, 2 of them new (what a beer's lines may be, and 4 KB
     exactly), and `<id>.lines` is a beer's file name now, `upload.lines` not.
   - Tap 3 kept its beer (Pint) and its shown time, with `"lines": false`.
   - A made-up beer saved with lines had `"lines": true`, and `GET /library/<id>.lines`
     gave them back as JSON, never cached. Sent again with other lines, they were
     replaced; sent with no `lines` part, kept; with `[]`, taken away (the route then
     404). A line break, a JSON object and 4,097 bytes were turned away (400) leaving
     the lines as they were; exactly 4,096 bytes were kept. The lines survived a
     restart, and removing the beer removed them. The log says "beer shown again,
     a1190d24, with lines".
2. **Lines: the rules and the drawing,** shared by the web app and the voice service
   (`app/web/src/text-lines.ts`): reading and checking lines, where each goes, drawing
   them crisp, and the ABV (finding, setting, reading what was said). Check: unit
   tests, and pictures drawn in Node to look at.

   Done 2026-12-06:
   - `app/web/src/text-lines.ts`, with 26 web app tests: the rules (characters,
     tidying, each font's characters, sizes, colours as the panel's), reading lines
     back and leaving out broken ones, 4 KB, where a line goes in the square and on
     the whole screen (with its outline inside the window), stamping the tap's bytes,
     and the ABV (one decimal, the ABV line, changing it in place, adding it).
   - In Node, 9 voice service tests with the app's fonts: only the line's colours
     with nothing between at the edges, inside the window at every side, the bands
     of the whole screen, lines in order, smaller to fit, and squeezed at 12px when
     even that is too wide, bold and Permanent Marker, and a beer's square (the
     library's picture) the same with lines or without. The recorded JPEG CRC-32
     still holds.
   - Pictures drawn with tap 1's Sour Batch Kids, read from its library: the ABV line
     is solid black letters with a clean white outline, and the picture's dots stop
     at it. `pnpm samples` now draws a beer with lines too.
   - Ready for the voice service: reading what was said as an ABV is left for step 4,
     as only voice needs it.
3. **Web app.** The Lines settings, drawing in Compose and the preview, dragging,
   saving and loading with the library, and Edit the picture on the tap. Check: unit
   tests; I upload it to tap 3 and try it in headless Chrome, sending to tap 3's screen.

   Done 2026-12-06:
   - All 201 web app tests pass: the library's `lines` (read, and none from older
     firmware), the copy shown last's lines winning even when it had none, fetching
     them (404 is none), saving with and without `lines`, a new line's place, the
     Up–down snapping, dragging, finding the line under the pointer, and the ABV line
     going above a line at the bottom.
   - Uploaded to tap 3. In headless Chrome at a phone's size, on tap 3's page:
     `test-lines-beer.png` named itself "Test Lines Beer"; Add ABV gave "5.0% ABV"
     with "5.0" selected, so typing 5.2 made "5.2% ABV"; Add a line went to the top,
     and took Permanent Marker and red. Compose showed both over the image, the
     preview showed them crisp above the strip, and Upload to display sent it to
     tap 3, whose library copy then had `"lines": true` and both lines. After Reset,
     no lines; picking the beer from the Library, and Edit the picture on the tap,
     each brought both back, with its name. No page errors.
   - At a desktop's size, dragging a line 100px down the picture moved it to 0.311,
     and the pointer shows it can be dragged. The picture had scrolled out of view
     once a line's field took the cursor, so my first drag missed it: something to
     know on a phone, where the field is below the picture.
   - With No laser picked but not sent: the preview was the whole screen (120,000
     bytes), "Berlin" and "Lager" in the bands. Nothing was posted to the tap.
   - Found and changed: a second line first went to the bottom, onto the ABV line;
     new lines now take the first free place. Add ABV went onto "Lager"; it now goes
     just above it (see The ABV).
   - Added at your review (2026-12-06): Auto, for a line's colour and its outline
     (`text-lines.ts`, `lineColours`). Auto letters are black on a light picture and
     white on a dark one, an Auto outline the other way round, by the mean relative
     luminance (WCAG) of the composed picture behind the line's box, each time it's
     drawn, in Compose, the preview and by voice. The switch is where black and white
     contrast equally: #767676 is light, #757575 dark. The ABV line and a new line
     start Auto with an Auto outline; a beer's saved lines keep their colours. The
     firmware keeps lines unread, so it's unchanged; tap 3 has the web app from
     9a8c417. Checked in headless Chrome on tap 3, nothing uploaded, with a picture
     light above and dark below: "Berlin" at the top came out black (2,074 black
     pixels in its rows of the preview, 38 when set to White), and "5.2% ABV" at the
     bottom white (1,762 white pixels, 138 when set to Black). With No laser, the ABV
     in the band below was white too. Tests: 9 more in the web app (210), 2 more in
     the voice service drawing lines on a real canvas, and a whole beer composed
     dark and light (449).
   - Changed at your review (2026-12-06): the lines are in order, top to bottom
     (`linesInOrder`). Test Lines Beer listed "5.5% ABV" before "Test Lines", as kept,
     though "Test Lines" is at the top. Now they're put in order as they load, a new
     line goes in its place, and a line moved past another takes its place once it's
     let go (on the picture or the Up–down slider; with the keyboard, at each step,
     the focus staying in the slider), the same line open (`settleLines`: the lines
     and the open one are one state, so it works on the latest move). They're kept in
     that order, and drawn by place, so a lower line goes over a higher one wherever
     they meet, by voice too. Checked in headless Chrome on tap 3 (9dfea4c), nothing
     uploaded: loaded "Test Lines", "5.5% ABV"; Add a line went between them; the
     slider dragged "Test Lines" past "Middle", the list held still while dragging
     and changed when let go, "Test Lines" still open; Home took it back, the focus
     still in its slider; dragging the ABV line up on the picture put it second. Web
     app tests 215, voice service 450.
   - Added at your review (2026-12-07): text mode has an Outline too, None to start or
     any colour from its colour picker (None first, as for a line), drawn round every
     line of text before the letters, as wide as a line's outline (`outlineWidthFor`).
     It's kept in how the page drew the picture (`source`, `outline`, null for none;
     text from before has none), so "Edit the picture on the tap" and a new layout
     bring it back. The firmware keeps `source` unread, so it's unchanged. Checked
     on tap 3 (`6ce45b2`) in headless Chrome: None pressed to start; yellow
     letters on white got a black edge (about 5,500 more black pixels in the
     preview, the yellow the same) and None gave back the same pixels; "Outline
     test", yellow outlined red, uploaded, and the tap's `source` kept `outline`;
     after a Reset, "Edit the picture on the tap" brought back the text, the yellow
     and the red outline. Tap 3 then set back to Keg ready. Web app tests 216.
   - Added at your review (2026-12-07): an outline's Thickness, Thin, Normal or
     Thick, for lines and text mode alike (`OutlineThicknessPicker`, three buttons
     under Outline, greyed out with no outline). In step with the size, as you
     agreed: about a twentieth, a twelfth (as before) or a seventh of it each side,
     at least 2 pixels, Thick always wider than Normal (`outlineWidthFor(size,
     thickness)`). Kept with each line (`thickness`) and in text mode's `source`;
     lines and text from before read as Normal, a wrong one as broken. Each line
     now takes about 21 bytes more, so 4 KB holds 19 of the longest lines (40
     two-byte letters), 24 of 40 plain letters, 29 short ones. Firmware unchanged.
     Checked on tap 3 (`36ebcc4`) in headless Chrome: Test Lines Beer's lines, saved
     before, read as Normal; the preview's outline grew Thin < Normal < Thick for a
     line (red, about 1,400, 2,500 and 3,600 pixels) and in text mode (black, about
     3,400, 5,600 and 8,400); with no outline the buttons greyed out, and the pick
     came back with it. "Test Lines" set Thick and uploaded was stored as
     `"thickness":"thick"` and came back from the Library; a Thick text picture came
     back from "Edit the picture on the tap". `dev:show` sending the beer from the
     library, then its ABV, kept the thickness. Tap 3 then set back to Keg ready.
     Web app tests 220, voice service 452 (thin, normal and thick round the same
     letters; a thick outline still inside the window).
4. **Voice service.** Lines for library and KegLand beers, `abv`, the ABV request,
   `dev:show`. Check: unit tests with fake taps; `dev:show` against tap 3.

   Done 2026-12-06:
   - All 436 voice service tests pass, 97 of them new (339 before, one failing since
     step 3, as the tap client's beers now have `lines`): reading spoken ABVs (35
     ways of saying one, and 19 that aren't one, such as "fifty-two", "twenty five"
     and "-5"); `abv` in requests and the `abv` request; a beer's lines from a tap (404 is
     none, broken ones left out, 4 KiB at most), and the `lines` part, sent before
     the pictures; a library beer with the lines of the copy shown last, none when
     that copy has none, the ABV said put in its ABV line or a new one, and nothing
     sent when its lines can't be fetched; a KegLand beer finding its lines on
     another tap by its ID; and changing the ABV, with each refusal.
   - Against tap 3, with `dev:show`: `--abv "four point eight percent."` found the
     test beer on its screen, changed "5.2% ABV" to "4.8% ABV" and kept "Test Lines";
     the picture read back from the tap shows both, crisp. The beer was marked shown
     after the upload, so it's still the beer on the screen. `--library "test lines
     beer" --abv "5,5%"` read all three taps' libraries (taps 1 and 2 on the old
     firmware) and sent "5.5% ABV". `--beer "hazy ipa" --abv "six point five"` saved
     BoJak's Calypso Hazy IPA to tap 3 with "6.5% ABV"; asked for again with no ABV,
     it came back with "6.5% ABV", so the ID worked out before sending is the tap's
     (01042c2e). "fifty two" was turned down without asking the tap, and after a keg
     state, `--abv 5` said tap 3 isn't showing a library beer.
   - Found and changed: a beer whose lines can't be fetched isn't sent, as sending it
     without them would leave it with none from then on (see Voice service). An
     unread ABV's log line says why ("Not an ABV of 0 to 20%."), never what was said.
   - Fixed at your review (2026-12-06), in the voice service: a beer is never sent
     to a tap whose own library doesn't answer. Before, a KegLand beer was then saved
     to it with no lines, taking away those it kept, and a library beer with another
     tap's lines, maybe older. A tap with no library (404, `NoLibraryError`) still
     gets it, and another tap that doesn't answer is still left out. Six tests, the
     four that should fail on the code before do; 447 voice service tests pass.
     Checked on tap 3 with `dev:show`: "hazy ipa" from KegLand and "test lines beer"
     from the library, no ABV said, came back with their ABVs, every library
     answering.
5. **Home Assistant.** `DavbarAbv`, the "at {abv}" sentences and the actions. Check:
   hassil on the laptop, with the sentences in the docs' table.

   Done 2026-12-06:
   - Checked with Home Assistant's matcher (hassil 3.13.1) on the laptop: the 14
     sentences in the docs' table match as before, with the same slots. New ones:
     "Set the ABV on tap 1 to 5.2%.", "change the a b v of tap two to five point two
     percent", "Update the A.B.V. for tap 3 to 4.8 percent.", "set tap three the
     alcohol to 6%", "Change tap 2 ABV to four and a half.", "Tap 1 is 5.2% ABV." and
     "tap one is now five point two percent alcohol" all match `DavbarAbv` with the
     tap and the ABV as said (the full stop left off). "update tap 1 with berlin
     lager from the library at 5.2%" and "put Sour Batch Kids from library on tap 2
     at four point eight" match `DavbarLibraryBeer` with `abv`, and the KegLand ones
     `DavbarBeer`. "tap 1 is ready" is still a keg state, and tap 4 matches nothing.
   - Found and changed: "A.B.V." matched nothing, so the ABV words take it too.
     Home Assistant sends a template that reads as a number as a number, so "set
     tap 1 ABV to 5.2" would have sent `5.2`, which the service turned away; it now
     takes a number for `abv`, and for `query` too (a beer called "1664" had the same
     problem before this work).
   - Added at your review (2026-12-06): "set tap 3 to 5%", with "%", "percent" and
     "ABV" optional. Home Assistant picks the match with the fewest wildcards, so a
     wildcard there would have taken "set tap 3 to Sour Batch Kids from KegLand at 5%"
     from the beer sentence (two wildcards). The number is `abv_number`, a range of 0
     to 100 in tenths, not a wildcard. Checked with hassil's `recognize_best`, as Home
     Assistant picks: every value from 0.0 to 20.9 as "5.2%." and "5.2 percent abv",
     words ("five point two"), and all 21 sentences from before this work, which match
     as on `master`, each matching only one sentence. "5.25" and "four and a half"
     need the ABV word ("set tap 3 ABV to four and a half").

6. **Docs.** `docs/web-app.md`, `docs/voice-service.md`, `docs/display.md`, the firmware
   README. Then a pull request against `master`, with your checks.

   Done 2026-12-06:
   - `docs/web-app.md`: Lines of text, under Compose, and the lines in The Library.
     `docs/voice-service.md`: a new Lines and the ABV section, the steps of both
     kinds of beer, `abv` and the ABV request in the API, the new codes, time
     limits, `dev:show --abv`, the four intents, the actions' `abv`, and the new
     sentences in the table to test. `docs/display.md`: lines in the bands, and
     inside the window. The firmware README: `<id>.lines` and the routes. The
     README's links and overview mention lines and the ABV.
   - Tap 3 has the firmware and web app from this branch's last commit, uploaded
     again so it runs exactly what the pull request has.


## The pull request's review (2026-12-07)

Seven P2 comments, then two more on the same threads. Each fixed in its own commit, and
checked on tap 3 (`4bb51bc`) unless said otherwise; the rollout is a step to take
instead. Each thread has a reply saying what was done (2026-12-07).

- **A missing lines file** (404) for a beer the library says has lines was read as
  none, so sending the beer could wipe its lines. Now a failed read, in the web app
  and the voice service (fd914f8).
- **The beer on the screen** was the one shown last, at or after the picture was sent,
  which could be the wrong beer, and the ABV request would change it. First, two beers
  shown in the same second gave none (fd914f8), and a keg or text picture, which goes
  with its source, was never taken for a beer (ad3fa7e). The second comment found more:
  a keg board moved in the square goes with no source, and a beer marked shown again
  from Make room, after another picture was sent, looked like the one on the screen.
  So now every beer goes to the tap with its library ID as the picture's source, from
  the web app and the voice service, and `beerOnScreen` goes by that alone: a picture
  that doesn't name a beer the tap's library has is no beer, whatever the times
  (bfd148e). The web app makes the library's JPEG before the upload, to send its ID
  (its CRC-32, as the tap works it out). The voice service's test of a picture with no
  source, and a beer shown just after it was sent, fails on the code before. In
  headless Chrome, the built page against a stand-in tap: the picture went with the
  ID of the JPEG then saved to the library (checked with zlib); "Edit the picture on
  the tap" loaded that beer and its line; with no source it asked the library nothing
  and gave the tap's copy. On tap 3 (`05b06a6`), whose screen named Sour Batch Kids
  by its ID, sent by the voice service: "Edit the picture on the tap" loaded it from
  the library, with its "4.2% ABV" line, and asked nothing else.
- **The Up–down slider's arrow keys** stuck at the top, middle and bottom: every change
  snapped, and a key's step was smaller than the snap. Now only a drag snaps, and a
  key moves 0.005, about 2 pixels (c312ed5). In Chrome: 0 → 0.015 in three presses,
  Home 0, 1 → 0.99 in two; a drag to about 0.51 still gave 0.5, and to 0.3, 0.3.
- **"Edit the picture on the tap"** opened the tap's copy, with the lines drawn in,
  when only the beer's lines failed. Now it says so, to try again (ea11d41, 4bb51bc).
  In Chrome, with the lines request made to fail: the message, Compose left empty,
  the button back; trying again loaded both lines.
- **Letters reaching past their width** (Permanent Marker's J and T) lost strokes in
  the tap's pixels, cut to a box from the font's width. Lines are now placed and cut
  by their ink, drawn left aligned from its left edge, squeezed lines too (27d3670).
  A new voice service test compares the tap's pixels with the line drawn whole; it
  fails on the code before. In Chrome, a 120px J at the left: all 3,477 of its
  pixels in Compose are black in the preview, from x 23.
- **The firmware** stored lines that weren't JSON if they had the brackets. A strict
  JSON check now turns them away (cfd380d). On tap 3, `[not JSON]` for Test Lines
  Beer got 400, and its lines were unchanged.

Not changed in the code, as you said: a tap on old firmware reports no lines for a
beer, and its copy, shown last, would take away another tap's lines when the beer is
sent from the Library. The second comment asked for the rollout to be a stated step,
so the pull request now says: upload and check every tap before using lines for real,
in the web app or by voice, and until then show no beer that has lines on tap 3 on
taps 1 or 2.

Firmware tests 110, web app 221, voice service 455.

## Your checks at the end

On tap 3, and on the Pi once you've pointed it at this branch (one command at a time, as
before). Listed in the pull request. All passed by 2026-12-08, with the fixes they
asked for in the sections below.

## From your checks (2026-12-07)

- **"Kigland".** Whisper often hears KegLand as "Kigland", and no beer sentence
  matched it. The sentences now say KegLand with a `kegland` rule: "kegland" or
  "kigland", either as one word or two (a183f92). Checked with Home Assistant's
  matcher (hassil 3.13.1): "Update tap 3 with Sour Batch Kids from Kigland at 4.2%."
  and the others match `DavbarBeer` with the same slots as "KegLand", and the 34
  sentences checked before, and the docs' table, match as they did. On the Pi: a
  pull, then Conversation: Reload.
- **The library's name in the answer.** "Sent Fresh3 - Sour Batch Kids - Sour Ale
  (Fresh Wort Kit), 4.2% ABV, to Tap 3, and saved it to its library." didn't say what
  to ask the library for. It now ends "as Sour Batch Kids": the name the library knows
  the beer by. That's the name it was saved with, or for a beer already in the tap's
  library, that copy's own name if it has one, as the tap keeps it. Left out when it's
  KegLand's title (3c25928). The new answers' tests fail on the code before. On the
  Pi: a pull, then the voice service rebuilt.
- **The same fonts for lines and text mode.** Lines had Roboto and Permanent Marker;
  text mode had Roboto and the browser's Georgia, Arial, Verdana and Courier New,
  which the Pi and most phones haven't got, and which can't be built in (Microsoft's
  licence). Now both have Roboto, Gelasio (a serif, shaped like Georgia), Cousine (a
  typewriter font, shaped like Courier New) and Permanent Marker, built into the app
  page and the voice service, Gelasio and Cousine under the SIL Open Font License,
  with bold for all but Permanent Marker (73c9875). Text from before in Georgia or
  Courier New reads as Gelasio or Cousine, and in Arial or Verdana as Roboto. The app
  page grows by 59 KB, to 222 KB gzipped; with the setup page, 326 KB of the tap's
  512 KB. Fontsource's Latin files lack some rare punctuation (‰, †, ‐ and others),
  Roboto's too, so a line could have them and be drawn in another font: the rule is
  now what all three have, and `pnpm fonts:subset` and a test check each file has it.
  On tap 3, in headless Chrome: Lines and text mode list the four; each draws its own
  picture; Bold changes Roboto, Gelasio and Cousine, and is off for Permanent Marker.
  The voice service's test draws Gelasio and Cousine, regular and bold, with the same
  pixels as Fontsource's files, and fails without them registered. On the Pi: a pull,
  then the voice service rebuilt.

Web app tests 229, voice service 459.

## One Compose mode (your decision, 2026-12-07)

Text mode's controls were behind the lines': a number box for the size, no left or
right, no up and down. Lines do all of that, each line with its own size, font and
colour, which one box of several lines couldn't. So text mode goes, and Compose's image
is optional.

- **With no image,** the picture is the background, a solid colour or a gradient (not
  the blurred image, as there's none), with the lines over it. "Add a line" or "Add
  ABV" with no image starts one, the first line in the middle. An image added to it
  keeps the lines; a new image in place of another starts with none, as before.
  "Remove image" takes the image away and keeps the lines and background.
- **Not saved to the library** (your choice): a beer's ID is its picture without the
  lines, so two pictures of words on white would be one beer. The Name field shows only
  with an image.
- **How the page drew it:** `{"kind":"text","background":…,"lines":[…]}`, so a new
  layout draws it again, and "Edit the picture on the tap" brings the lines back to
  edit. The tap keeps up to 2 KB of it, about 12 lines (it kept 1 KB); past that,
  Upload to display is off until a line is deleted, as with a beer's 4 KB of lines.
  Text sent before in text mode's form isn't read back: everything on the taps is
  temporary for now, so it comes back as the tap's six-colour copy.
- **Any colour for a line** (your choice): the six and Auto stay, with a colour box and
  the eyedropper beside them, in the same colour picker as the background's. A colour
  other than the six is mixed from them in dots, as the screen mixes it anywhere, but
  only inside the letters, whose edges stay crisp. Thin letters may break up; the hint
  says so. The voice service draws them the same.
- **Gone:** text mode's words in dithered colours with soft edges (lines are crisp),
  one box for several lines, sizes over 120px, and `defaultText` in the device config,
  which only text mode used.

Steps, each checked, committed and pushed:

1. **Lines take any colour.** The model, drawing (web and voice), the colour picker
   with Auto, the eyedropper from the picture, tests.
2. **One Compose mode.** Text mode out; the picture with no image; its source; the
   firmware's 2 KB; tests.
3. **Tap 3, docs and the pull request.**

Done: 39c4a29 (any colour), 97dc477 (one mode), then the docs. In the browser, against
the dev server: the colour row is Auto, the colour box, the six and the eyedropper,
for the background's colours too, and without Chrome's eyedropper a click on the
picture takes the colour; orange letters come out as red and yellow dots. With no
image: the first line goes in the middle, the background offers no blurred image,
Upload is off until a line has words, an image added keeps the lines and Remove image
keeps them too, a second image starts with none, Reset Compose clears all, and 16
lines turn Upload off with the message where 12 don't. On tap 3 (97dc477): orange
Gelasio and Permanent Marker on a radial gradient, sent, then a fresh page's "Edit the
picture on the tap" gave the same two lines, colours, fonts and background, and a
preview the same as the tap's ("On the tap"). Berlin Lager, which the tap showed, was
put back unchanged after. Firmware tests 110, web app 234, voice service 460.

## The pictures kept in sight (your request, 2026-12-08)

With several lines open, their settings pushed the pictures off the top of the window,
on a desktop and more so on a phone. Compose's square stays in sight now, on the
page's own scroll rather than a second scroller, which on a phone traps swipes and
keeps the address bar from sliding away:

- **Compose's square** sticks to the top of the window while its controls scroll
  under it: at most 45% of the window's height side by side, 40% on a phone. You chose
  the square over the preview on a phone, as it's where a line is dragged.
- **The preview's picture** sticks too, side by side, as Compose's square does: the
  heading scrolls away, and Upload and developer mode's test values pass under it. At
  first the whole preview panel stuck, no taller than the window, but with the test
  values open that squashed the preview, and its heading stayed while Compose's went
  (your check); you had it unpinned (3314320), then asked for it pinned the way
  Compose's square is. Now only the picture sticks, at most the window's height less
  250px (so about 225px below it to scroll the controls in), and what's under it never
  changes its size. On a phone the preview still scrolls with the page.
- **A phone's keyboard** resizes the page (`interactive-widget=resizes-content` in
  index.html's viewport), so the square shrinks with it and the line being typed
  stays in sight. Chrome on Android follows it; Safari on an iPhone doesn't, and the
  keyboard covers the page there as before.

Checked in headless Chrome against the dev server, scrolled to the bottom of a line's
settings: at 1280 x 800 the square was 360px; at 1366 x 650, 293px; on a 412 x 915
phone, 352px. The square sits over the controls passing under it, and a size changed
down there redrew the line in it. The pinned preview, the same way, with developer
mode on and off: 367 x 550 at 1280 x 800, 267 x 400 at 1366 x 650, 400 x 600 at
1920 x 1000, its size the same scrolled to the bottom as at the top. The temperature
slider, scrolled to just under it, moved its strip; at the bottom with nothing
composed, Show on device was in sight under it. On a 412px phone it scrolled with the
page.

## Sliders for the test values (your request, 2026-12-08)

Developer mode's temperature and battery were number boxes alone; sliders are easier
by finger and mouse. Each now has a slider beside its box, as the percentage had:
battery 0 to 100, temperature -10 to 30°C in tenths (a cold keg to a warm room, and
-10.0° is the widest reading the strip shows in that range), while the box still
takes what the tap does, -20 to 50, the slider sitting at its end past that. Litres
keeps its box alone, as the percentage's slider sets it. Checked in headless Chrome on
the dev server, at 1280px and on a 412px phone: the sliders set the boxes and the
preview's strip, two right arrows took 4.0 to 4.2, -18.5 typed stayed in the box with
the slider at -10 and no error, and the three sliders are the same length.

## Spaces at the ends of a line (your request, 2026-12-08)

Spaces typed before or after a line's words were trimmed, and a line was placed by
its letters' ink, so neither moved it; you wanted `Berliner` left and `   Lager` to
end with their r's together. Now a line keeps the spaces at its ends, in the web app,
on the tap and in the voice service, and they count toward its 40 characters. Each
takes the room of a space in the line's font and size: the box a line is placed by
is its letters with their outline, plus the spaces before and after, so a space moves
the letters in from the side they're aligned to, half as far when centred. The letters
are still drawn without the spaces, and a line still has to have something other than
spaces. Auto goes by the letters' box, not the spaces. Shrinking to fit counts the
spaces, and squeezing at 12px narrows them with the letters. Line breaks and tabs
still become spaces.

It's close, not exact: letters sit a little differently in their own room, so in
Cousine, where each character is 0.6 of the size across, `   Lager` and `Berliner`
both left at 48px end within 3 pixels of each other (2, in the voice service's
test); Size finishes it. Old lines were kept trimmed, so they're unchanged. Checked
in headless Chrome on the dev server: three spaces typed before `Lager` moved it in,
the dashed box taking in the spaces; `Lager   ` right moved in from the right; and
both were sent with their spaces. On tap 3 (`3a38f94`), read-only: `   Lager` over
`Berliner` in Cousine, the r's lined up. Web app tests 235, voice service 461, one new
in each.

## Compose's whole screen with no laser (from your checks, 2026-12-08)

With No laser picked, the picture is the whole screen and a line at the top or bottom
goes in the bands, but Compose showed only the square, so the ABV line on Test Lines
Beer dropped out of sight there, where it couldn't be picked or dragged, and you want
lines near the top and bottom of the whole screen. Now, with no laser, Compose shows
the whole screen, as it's sent: the image in the middle square, panned and zoomed in
it as before, the background in the bands, and the lines where they go, picked and
dragged in the bands as anywhere. A keg board shows whole, and the eyedropper takes
from the bands too. The square is still all the library keeps. With a laser nothing
changes. Its size: as tall as the preview beside it on a desktop, and about 55% of the
window's height on a phone (36dvh wide), smaller with the keyboard open.

Checked in headless Chrome on the dev server, nothing sent: Test Lines Beer with "Test
Lines" and an ABV, then No laser: Compose went from 360 x 360 to 367 x 550 at
1280 x 800 (the preview's size) and 329 x 494 on a 412px phone, the ABV drawn in the
bottom band; pressing on it there picked it, and dragging took it up to 0.875. With
no image, a gradient filled the whole screen; the eyedropper took the colour from the
top band and from the bottom; a wide image at Fill still panned; Keg ready showed its
whole board, as the preview did. Then on tap 3 (`296ec47`), read-only, nothing sent:
the same sizes, and the ABV in the bottom band, picked there and dragged up to 0.875.
Firmware tests 110, web app 235, voice service 461.

## "Tab" for "tap" (your request, 2026-12-08)

Whisper often hears "tap" as "tab", and no sentence matched it. Now every sentence
takes the `tap_word` rule in place of "tap": "tap", "tab", "taps" or "tabs", as the
`kegland` rule does for KegLand. Sentences only, so the Pi needs a `git pull` and
Conversation: Reload, with no rebuild or restart. "Top", "tip" and "table" are left
out: less likely, and they could clash with other words.

Checked with hassil 3.13.1, as Home Assistant picks a match: the 89 sentences checked
before (the docs' table, the ABV and "Kigland" checks) match exactly as they did,
the four meant not to match still don't, and each with "tab", "taps" or "tabs" in
place of "tap" (267) gives the same intent and slots. "Put Tab Cola from KegLand on
tab 3" still gives the beer "Tab Cola".

## Not in this work

- Redrawing a beer's lines for the other layout when a laser is chosen or taken away
  with nothing in Compose.
- Lines on the keg boards.
- Moving a line sideways other than left, centre and right.
- More fonts. Each built-in font adds to the page every tap serves, and the voice
  service needs it too.
- The other taps: firmware and web app go on tap 3 only, as you asked, and taps 1 and 2
  are uploaded after the merge, before lines are used for real. Until then they work
  beside it but keep no lines, so a beer with lines on tap 3 isn't shown on them.
