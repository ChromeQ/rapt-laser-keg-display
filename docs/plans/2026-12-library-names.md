# Library names plan

Branch `feature/library-names`. Each step is agreed before it starts, and checked before
it's committed.

## Goal

Say "Update tap 1 to Berlin Lager from the library", and tap 1 shows the Berlin Lager
picture from the beer library, though it's a picture made in the web app rather than
one from KegLand.

That needs names. A tap keeps each beer's picture, its thumbnail, and an index line of
`<ID> <last shown>`, where the ID is the picture's CRC-32. Nothing says which beer is
Berlin Lager. So:

- each beer gets a name, stored with it on the taps;
- the web app names beers when it saves them, and renames them in the Library,
  including those saved before names existed;
- the voice service names the KegLand beers it saves, and finds a library beer by
  name.

## Decisions (2026-12-03)

- **On the taps, in `index.txt`.** The name goes on the beer's index line. The user
  never goes back to older firmware ("fix forward"), so the line can change format.
- **KegLand names trimmed.** "Fresh3 - Drop Bear Draught - Pseudo Lager - Fresh Wort
  Kit" is saved as "Drop Bear Draught" (see Trimming KegLand's names).
- **When taps disagree, the most recent copy wins.** A beer renamed while one of its
  taps was off keeps the old name there. Its name is the one on the copy shown most
  recently; renaming again updates the rest.
- **Loose matching.** A spoken name matches without capitals or punctuation, in part,
  in any order, and with a letter or two wrong (see Finding a beer by name).

## Design

### A name

- 1 to 40 characters once spaces at either end are trimmed and runs of spaces are made
  one. Any letters (accents included), digits, spaces and punctuation; no control
  characters, so never a line break.
- Optional. A beer with no name works as now; it just can't be asked for by voice.
- Not part of the ID: renaming a beer doesn't make it a new one.

### Firmware

- **`index.txt`.** Each line is `<ID> <seconds>`, or `<ID> <seconds> <name>` for a named
  beer: the name is the rest of the line. The tap reads both, so existing indexes keep
  their shown times, and the next save writes them in the new format. `Shown` gets a
  `name`. The rules stay in `lib/BeerLibrary`, with laptop tests.
- **`GET /library`.** Each beer gets `name`: its name, or `null`.
- **`POST /library`.** Takes an optional text part, `name`, beside `image.jpg` and
  `thumbnail.jpg`. A name fills in a missing name but never replaces one, so asking
  KegLand for a beer you've renamed keeps your name. A name that breaks the rules is
  turned away (400) before the picture is saved.
- **`POST /library/name`** (new). Form fields `id` and `name`; an empty `name` removes
  the name. Answers 200 `{success, id, name}`, 404 for a beer the tap doesn't have, and
  400 for a name that breaks the rules. Same origins as `POST /library/remove`
  (`allowTapPages`): this tap's page, the other taps' pages, and through the home's
  proxy.
- **Log.** "beer named" with the ID, as "beers removed" does.

The web app accepts extra fields in `GET /library`, so taps with new firmware and the
web app as it is now still work together while the steps roll out.

### Web app

- **Library grid.** Each beer's name under its thumbnail, above "Tap 2 · 11 Nov". The
  name is the one on the most recently shown copy that has a name.
- **Renaming.** With exactly one beer ticked, a "Rename" button next to "Remove" opens
  a name field with the current name. Saving sends `POST /library/name` to every tap
  that has the beer, as removing does; any tap that couldn't be reached is listed, and
  keeps the old name until the beer is renamed again. The Keg empty and Keg ready
  boards can't be renamed.
- **Uploading.** In image mode, a "Name" field under the picture's source, filled in
  when a picture loads:
  - a file or address: from its name, `berlin-lager.png` giving "Berlin Lager"
    (extension dropped, `-` and `_` made spaces, each word capitalised). A camera's
    or screenshot's name (`IMG_1234`, `PXL_…`, `Screenshot …`) gives nothing;
  - a pasted picture: nothing;
  - a beer picked from the library: its name.

  The name is sent with the save. Changing the field only names the beer being saved;
  renaming a saved one is done in the Library.

### Voice service

- **KegLand names.** A beer from KegLand is saved with its trimmed name.
- **A library beer.** A new request, `{tap, action: "library", query}`, with the same
  rules for `query` as a KegLand beer's. Step by step:
  1. Ask every tap for its library (`GET /library`, 5s each, all at once). A tap that
     doesn't answer is left out.
  2. Find the beer by name (below).
  3. Fetch its picture and thumbnail from a tap that has it, the asked-for tap first.
  4. Draw the picture for the tap as a KegLand beer is drawn: the square, or on a tap
     with no laser the whole screen, on a blurred copy of itself.
  5. Send it (`POST /image`), then save the same JPEG and thumbnail, with the beer's
     name, to that tap's library: the bytes are the library's own, so the ID stays
     the same and it never makes a second copy.
- **Answers.**

  | Case | Code | Speech |
  | --- | --- | --- |
  | Sent | (none) | "Sent Berlin Lager to Tap 1." plus the library outcome, as for a KegLand beer |
  | No name fits | `not_in_library` | "I couldn't find Berlin Lager in the library." |
  | Two or more fit as well | `several_in_library` | "More than one beer fits Lager: Berlin Lager and Moon Dog Lager. Say more of its name." |
  | No tap answered | `library_unreachable` | "I couldn't reach any tap's library." |
  | No tap that has it gave its picture | `library_unreachable` | "Berlin Lager's picture couldn't be fetched from any tap, so nothing was sent to Tap 1." |
  | Its picture couldn't be read | `source_failed` | "The library's picture of Berlin Lager couldn't be read, so nothing was sent to Tap 1." |

  Busy taps, time limits, the token and the tap errors are as for the other requests.
  When more than four names fit, the first three are said, "and 3 more".
- **`dev:show --library "berlin lager"`** sends one to a tap from the laptop, and
  `dev:library` lists the names it would match against, touching no screen.

### Trimming KegLand's names

KegLand's product names have no single pattern. The rule keeps the beer's own name
for Fresh3 kits, which are the ones brewed here, and only takes away what's clearly
not the name from the rest:

1. Split the name at " - ".
2. Drop the parts about the product rather than the beer: sizes and packaging (`20L
   A-type Keg`, `15L`, `(1.7kg)`), "Fresh Wort Kit" and "All Grain Recipe Kit",
   whether a part of their own or in brackets.
3. If it starts with "Fresh3", the beer's name is the part after it. Otherwise, the
   parts that are left, joined with " - ".

| KegLand's name | Saved as |
| --- | --- |
| Fresh3 - Drop Bear Draught - Pseudo Lager - Fresh Wort Kit | Drop Bear Draught |
| Fresh3 - Sour Batch Kids - Sour Ale (Fresh Wort Kit) | Sour Batch Kids |
| Fresh3 - Scotty's Oatmeal Stout - (Fresh Wort Kit) | Scotty's Oatmeal Stout |
| Fresh3 - Lager Base Kit (Fresh Wort Kit) - 15L | Lager Base Kit |
| BoJak Brewing - Calypso Hazy IPA - 20L A-type Keg | BoJak Brewing - Calypso Hazy IPA |
| Black Rock Pilsner Blonde Beer Kit (1.7kg) | Black Rock Pilsner Blonde Beer Kit |

A name over 40 characters is cut at a word. One that reads badly is renamed in the
Library, and loose matching finds a beer from part of its name anyway.

### Finding a beer by name

Names and the spoken query are compared as words: lower case, accents and punctuation
taken off ("Scotty's" is "scottys"). A spoken word matches a word in a name if it's the
same, or, for words of 4 letters or more, one letter different (added, missing or
changed). A name's score is how many of the spoken words it matches, each word of the
name matched once, exact matches first (from the pull request's review).

- The beer is the one with the highest score, if that's at least half the spoken
  words, and no other name scores the same. Between names with the same score, one
  with more words matched exactly wins, and then one whose every word was said, so
  "lager" finds a beer called Lager beside Berlin Lager.
- A tie is `several_in_library`; too low a score is `not_in_library`.
- A name that's on several taps, or under several copies, counts once.

| Said (as Whisper writes it) | Library | Result |
| --- | --- | --- |
| berlin lager | Berlin Lager, Drop Bear Draught | Berlin Lager |
| Berlin Lager. | Berlin Lager | Berlin Lager |
| drop bear | Drop Bear Draught | Drop Bear Draught |
| drop bear draft | Drop Bear Draught | Drop Bear Draught (2 of 3 words) |
| lager | Berlin Lager, Moon Dog - Lager | both: `several_in_library` |
| berlin lagr | Berlin Lager | Berlin Lager (one letter missing) |
| hazy ipa | Berlin Lager | `not_in_library` |

### Home Assistant

A third intent, `DavbarLibraryBeer`, with the same `{beer}` wildcard:

- "(update|set) tap {tap} (with|to) {beer} from [the] library"
- "(show|put) {beer} from [the] library on tap {tap}"

Like a KegLand beer's sentences, these end in fixed words, so the intents can't be
confused. Its `intent_script` calls `rest_command.davbar_show` with `action: library`.
Your own beer names may be unusual words for Whisper; its `--initial-prompt` can list
them if they're misheard.

## Steps

1. **Firmware: names in the library.** `index.txt` with names, `name` in `GET /library`,
   the `name` part of `POST /library`, and `POST /library/name`, with laptop tests for
   the index and the name rules. Check: the tests pass; I upload it to tap 1 over the
   air, check that its existing beers and their shown times are still there, then name
   one with `curl` and see the name in `GET /library` and after a restart. Then taps 2
   and 3.

   Done 2026-12-03:
   - All 107 laptop tests pass, 7 of them new: the index with names, an index from
     before names, a bad name left out but its beer kept, and the name rules (spaces,
     any letters, 40 characters not bytes, control characters and broken UTF-8).
   - Tap 1 kept its 5 beers and their shown times, each with `"name": null`. It named
     Sour Batch Kids (`9c641cf5`) from `"  Sour   Batch Kids "`, and kept the name over
     a restart. It refused a line break, 41 characters, and a missing name (400), and
     a beer it didn't have (404). Renaming doesn't change when a beer was shown.
   - With a made-up beer, removed afterwards: saved with a name; sent again with
     another name, it kept the first; with its name removed, the next save filled it
     in; a name on two lines was refused; sent with no name, it kept its name.
   - Taps 2 and 3 kept their beer and its shown time. The device log has "beer
     named".
2. **Web app: names in the Library, and renaming.** Check: unit tests; I upload the web
   app to the taps; you name the beers already saved, from the Library on one tap, and
   see the names from the others.

   Done 2026-12-04:
   - All 162 web app tests pass, 9 of them new: which copy's name the grid shows (the
     last shown with a name, an unnamed later copy keeping it, unknown times), the name
     rules as the tap's (spaces, 40 characters counting an emoji as one, control
     characters), renaming on each tap that has the beer, and what the dialog says.
     Reading a library now also checks `name`, and a tap's list without names reads as
     beers with none.
   - Uploaded to taps 1 to 3. On tap 1's page, in headless Chrome at a phone's size,
     the grid showed "Sour Batch Kids" under its picture. The name field first put Save
     on a line of its own under Back, so the field now has its own row with Back and
     Save under it.
   - From tap 1's page, renaming the plain pint picture (`5c4a48a9`, on taps 2 and 3)
     to `"  Test   Pint "` said "Named it Test Pint." and both taps' `GET /library` had
     "Test Pint". Saving it empty said "Took its name away." and both went back to no
     name.
   - Naming your saved beers is left for your checks at the end.
3. **Web app: naming on upload.** Check: unit tests; uploading a file named after a
   beer saves it under that name, and a beer picked from the library keeps its name on
   another tap.

   Done 2026-12-04:
   - All 166 web app tests pass, 4 of them new: names from file names (extension,
     `-` `_` `+`, capitals, a size such as `1024x1024` left out, cut at a word to fit),
     no name from a camera's, a screenshot's or a paste's file name, or one that looks
     like an ID, names from image addresses, and the `name` part of a save. Besides
     IMG_, PXL_ and Screenshot, no name comes from DSC_, photo, image, download and
     the like, or from a name with no letters.
   - The page tidies a typed name's tabs and line breaks into spaces, here and when
     renaming, rather than turning it down.
   - Uploaded to taps 1 to 3. On tap 1's page in headless Chrome, with the browser
     answering `POST /image` and `POST /library` itself so nothing reached the tap:
     `berlin-lager.png` filled the Name field with "Berlin Lager" and its save sent
     that name; Sour Batch Kids picked from the library filled in its name, and
     sending it unchanged sent its name with its own JPEG; a keg board showed no Name
     field; `PXL_20261203_101010123.png` left it empty. Tap 1's picture and library
     were unchanged afterwards.
   - Sending a real beer to a tap, and seeing its name on another, is left for your
     checks at the end, as it changes a screen.
4. **Voice service: KegLand names, and the library request.** Check: unit tests with
   fake taps, including the matching table above; `dev:show --library` on tap 1 from
   the laptop; asking KegLand for Drop Bear Draught again names the copy saved without
   one.

   Done 2026-12-04:
   - All 329 voice service tests pass. New ones: the plan's matching table and the
     rules around it (accents and punctuation, one letter out only from 4 letters, at
     least half the words, the tie-breaks, a name counted once, unnamed beers never
     found); KegLand names, the plan's table and seven more; the library request's
     fields; reading a tap's library and its files; the name in a save; and the
     library command with three fake taps, for each answer above, a tap left out, the
     picture from another tap when the first can't give it, and a tap with no laser.
     The web app's 166 still pass, now sharing its library reader, `fitName` and the
     name rules with the service.
   - The log's details never have the name asked for, as for KegLand.
   - From the pull request's review: a word of a name could be matched by several
     words said ("lager lagerr" scored 2 for Lager). Now each word of a name is
     matched once, exact matches first, with a test that failed before the fix; 330
     tests pass.
   - `dev:library sour batch kid`, from the laptop, listed the three taps' libraries
     and found Sour Batch Kids on Tap 1.
   - With a stand-in tap on the laptop as the asked-for tap, and the real taps' libraries
     read but nothing sent to them: "sour batch kid" fetched the Sour Batch Kids picture
     from tap 1 and saved it to the stand-in with its name and a JPEG whose CRC-32 is
     `9c641cf5`, tap 1's ID for it, so it's never a second copy. "lager" found nothing,
     as no lager has a name yet. KegLand's Drop Bear Draught saved as "Drop Bear
     Draught" with CRC-32 `3dbc6552`, the ID of tap 1's unnamed copy, so sending it
     there names that copy (the tap fills in a missing name, step 1).
   - The bundled service started on the laptop and took `action: library`.
   - `dev:show --library` on a real tap is left for your checks at the end, as it
     changes a screen.
5. **Docs.** `docs/web-app.md`, `docs/voice-service.md` (the request, answers,
   sentences, and the old "the library has no names" limit gone), and the firmware
   README's routes. Check: you read them.

   Done 2026-12-04, for you to read at the end:
   - `docs/web-app.md`, The Library: names in the grid, the Name field and how it
     fills in, renaming, and `POST /library/name`.
   - `docs/voice-service.md`: the library request and its steps, finding a beer by
     name with the table, what's said, KegLand names in the library, the API's new
     codes and time limits, `dev:show --library` and `dev:library`, the
     `DavbarLibraryBeer` sentences and action, two more rows for testing the
     sentences, and the limits, with "the library has no names" gone.
   - `esp32/README.md`: names in the Beer library section and the index, and the
     routes.
6. **On the Pi, guided.** Rebuild the service; add the sentences and `intent_script`;
   Developer tools → Assist, typed, then spoken from the phone. Each part one command
   at a time with its check. Then a pull request against `master`, for you to merge.

   Done 2026-12-04:
   - The Pi's clone switched from `feature/voice-service` to `feature/library-names`
     (`6987019`), and the service was rebuilt. The build took longer than usual, as
     the voice service's `package.json` had changed, so its packages were all
     downloaded again; the container came back healthy, listening for tap1 to tap3.
   - On the Pi, `POST /show` with `action: library` and "hazy ipa" answered
     `not_in_library` after asking all three taps, and logged `tap1 library
     not_in_library (No beer's name fits.)`.
   - `DavbarLibraryBeer` added to `custom_sentences/en/davbar.yaml` (copy kept as
     `davbar.yaml.before-library`) and reloaded. In Developer tools > Assist, both
     library sentences matched it with the right tap and beer, and a KegLand and a
     keg-state sentence still matched their own intents.
   - Its `intent_script` added to `configuration.yaml` (copy kept as
     `configuration.yaml.before-library`); the configuration check passed, and after a
     restart, typing "update tap 1 to hazy ipa from the library" into Assist answered
     "I couldn't find hazy ipa in the library."
   - Everything that changes a screen is in your checks at the end, in the pull
     request.

   Added afterwards, as you asked: "tap two just kicked" and "tap two kicked it"
   matched nothing, as the short keg-state sentence took no "just" or "it". It's now
   "tap {tap} [is|just] {keg_state} [it]". Checked first with Home Assistant's own
   matcher (hassil 3.13.1) on the laptop: both, "Tap 2 just kicked." and "tap 1 just
   cleaned it" match DavbarKegState, and every sentence in the docs' table still
   matches as before. Then "died" joined `kicked` in the `keg_state` list, for "tap
   two just died" and "tap two died yesterday"; only the "died" sentences match
   differently.

## Not in this work

- Choosing between several beers by voice ("did you mean…"): the answer names them, and
  you ask again with more of the name.
- Names for the Keg empty and Keg ready boards, which aren't in the library.
- Checking for a KegLand beer under a name already in the library before saving it (a
  web-app copy of the same beer is still a second copy, as now).
- Removing a beer by voice.

## Checked as it's built

- That ESPAsyncWebServer passes a multipart text part (`name`) to the upload's request
  as a parameter, beside the file parts (step 1). It does (3.12.0): a part with no
  file name and no `Content-Type` becomes a POST parameter. While it reads each file
  part, it also keeps that part's own name as a file parameter called `name`, so the
  firmware asks for `name` as a field, not a file.
- That the index's names stay within what the tap can hold: 30 beers of at most 40
  characters, up to about 160 bytes each in UTF-8 (step 1). At most about 5.6 KB for
  the index, beside up to 2.6 MB of pictures.
- The trimming rule against more of KegLand's names (step 4). Five searches (fresh3,
  bojak, beer kit, pale ale, stout) gave 22 products, and each name came out as
  intended, such as "BoJaK Brewing - Sunray Haze Pacific Ale" (39 characters), "Into
  the JUNGLE" and "KAIJU Krush! Tropical Pale Ale". Seven of them are in the tests.
