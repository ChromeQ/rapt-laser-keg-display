# The Pi's files in the repo plan

## Goal

Everything DavBar adds to the home's Raspberry Pi lives in the repo, so a new Pi, or a
rebuilt one, can be set up again from it. Today the voice service's files are in the
repo, but Home Assistant's sentences and actions, Whisper's compose file and the Caddy
proxy exist only on the Pi, some of them copied into the docs.

After this, Home Assistant, Whisper and Caddy run from the clone (`~/dev/davbar`), as the
voice service already does. What isn't the repo's to keep stays in `/opt`: secrets,
certificates and Home Assistant's own state.

## Decisions (2026-12-04)

1. Its own pull request, after library names (#7).
2. Home Assistant reads the repo's files from the clone, mounted read-only, rather than
   copies of them.
3. Caddy is included, with your home's name, the taps' addresses and the login as
   placeholders, filled from its `.env` on the Pi.

To answer before step 1:

- Does Home Assistant work through Caddy, on port 2723, today? Home Assistant refuses
  proxied requests (400: Bad Request) unless `http:` names the proxy as trusted, and the
  Pi's `configuration.yaml` has no `http:`. If it doesn't work, this work can add it (see
  Not in this work).

  Answered 2026-12-04: Home Assistant's login page shows on 2723, so `http:` stays out,
  and step 4 checks it still does.

## Design

### The folder

```text
pi/
  README.md                 What's here, what stays on the Pi, setting up a new Pi,
                            updating, and checking the Pi matches
  home-assistant/
    compose.yaml            name: homeassistant, as now, plus the two mounts below
    custom_sentences/en/davbar.yaml
    packages/davbar.yaml    rest_command and the three intent_scripts
  whisper/
    compose.yaml            name: whisper, as now
  caddy/
    compose.yaml            name: caddy; builds the image; .env, data and config in /opt/caddy
    Dockerfile              Caddy with the DuckDNS plugin, as now
    etc/Caddyfile           Placeholders for the private values
    caddy.env.example       The variable names, with made-up values
```

The voice service's own files stay in `app/voice-service`.

### What stays on the Pi

| Where | What |
| --- | --- |
| `/opt/homeassistant/config` | Home Assistant's state: what the UI set up (the Whisper integration, the Assist pipeline), `secrets.yaml`, `configuration.yaml`, automations, its database and logs |
| `/opt/caddy/.env` | The DuckDNS token, your home's name, the taps' addresses and the login's hash |
| `/opt/caddy/data`, `/opt/caddy/config` | Caddy's certificates and account |
| Docker volume `whisper_whisper-data` | Whisper's downloaded model, which it downloads again if it's missing |
| `app/voice-service/voice-service.env` | The voice service's token |

`pi/README.md` lists these as what to keep when moving to another machine, beside
Home Assistant's own backups.

### Home Assistant

- `compose.yaml` keeps `name: homeassistant` and `container_name: homeassistant`, so
  Docker sees the same container, and it still mounts `/opt/homeassistant/config` at
  `/config`. On top of that, read-only:
  - `./custom_sentences` at `/config/custom_sentences`;
  - `./packages` at `/config/packages`.
- Folders, not single files: Git replaces a file when it changes it, and a mount of one
  file keeps showing the old one.
- `configuration.yaml` stays on the Pi. It gains two lines, and loses `rest_command:` and
  `intent_script:`, which move to the package unchanged:

  ```yaml
  homeassistant:
    packages: !include_dir_named packages
  ```

- The token stays in `secrets.yaml`, which the package names with `!secret`.
- The Pi's own `custom_sentences` folder is moved aside first, as the mount would hide
  it.
- Whatever branch the clone is on is what Home Assistant uses, after a sentence reload
  or a restart. Trying a branch before merging it is then just switching to it.

### Whisper

`compose.yaml` moves as it is, with `name: whisper`, so its model volume
(`whisper_whisper-data`) is the same one and nothing is downloaded again.

### Caddy

- `compose.yaml` builds `caddy-duckdns:local` from the `Dockerfile` (`docker compose up
  --build`), reads `/opt/caddy/.env`, mounts `/opt/caddy/data` and `/opt/caddy/config` as
  now, and mounts `./etc` at `/etc/caddy`, read-only: a folder again, for the same reason.
- The Caddyfile's private values become placeholders that Caddy fills from `.env` when it
  reads the file (`{$NAME}`):

  | Placeholder | For |
  | --- | --- |
  | `DAVBAR_HOME_NAME` | Your DuckDNS name |
  | `DAVBAR_TAP1_ADDRESS`, `DAVBAR_TAP2_ADDRESS`, `DAVBAR_TAP3_ADDRESS` | Each tap's address and port |
  | `DAVBAR_TAPS_LOGIN` | The login's user name |
  | `DAVBAR_TAPS_PASSWORD_HASH` | Its password hash, in single quotes, as it has `$` in it |

  `DUCKDNS_API_TOKEN` is already there.
- Caddy reaches the taps by address, as now: its image can't look up `.local` names.

### The old files

Once a service runs from the clone, its old `compose.yaml` in `/opt` is renamed
`compose.yaml.before-repo`. With the same project name, running the old one would quietly
put the old setup back.

### The docs

`docs/voice-service.md` points to the files in `pi/` instead of copying them, keeping
its explanations. `docs/web-app.md`'s Away from home points to `pi/caddy`.

## Steps

1. **The files and docs.** Write `pi/` from what's on the Pi, and update the docs. Check:
   - the sentences match as now, with Home Assistant's matcher (hassil) on the laptop;
   - every YAML file reads;
   - the sentences and package are the same as the Pi's, line for line;
   - no private value is in the repo (a search for your home's name, the taps'
     addresses and `$2`).

   Done 2026-12-04:
   - `pi/` as designed, with `pi/README.md` for setting up a Pi, updating it, and
     checking it runs from the clone. `docs/voice-service.md` links to the files
     instead of copying them, and the root README lists `pi/README.md`.
   - Home Assistant's matcher (hassil 3.13.1) gives the same intent and slots for all
     15 test sentences with the Pi's file and the repo's.
   - Apart from the header comments, the sentences are the Pi's file byte for byte.
     The package is the docs' copy of `configuration.yaml`'s sections, which you
     checked against the Pi line by line. Whisper's compose file adds only `name:` and
     comments, and keeps the docs' comment line, which the Pi's copy doesn't have.
   - Every YAML file reads. The package has only `rest_command` and `intent_script`,
     with the token still `!secret davbar_voice_service_authorization`.
   - The new lines have no private value: the only DuckDNS name, addresses and hash
     are the made-up ones in `caddy.env.example`. `pi/.gitignore` leaves out `.env`
     and `secrets.yaml`.
   - Caddy and Compose couldn't run on the laptop (no Docker; downloading them was
     refused), so the Caddyfile and compose files are first checked on the Pi in step
     2, as planned. Step 2 also starts by checking port 2723 as it is today.
2. **On the Pi, guided: check before changing.** Pull the branch. Then, with nothing
   switched yet:
   - `diff` the sentences and Whisper's compose file against the live ones;
   - add the new variables to `/opt/caddy/.env`;
   - have Caddy adapt both Caddyfiles, the old one and the repo's filled from `.env`, and
     diff the JSON. Identical JSON means they behave identically;
   - `docker compose config` for each new compose file, to see the mounts as Docker will
     make them.

   Done 2026-12-04, on the Pi:
   - Port 2723 shows Home Assistant's login page today.
   - The clone is on `feature/pi-config` (5e262d4).
   - The sentences differ from the live file only by the repo's 3 comment lines. The
     package is the same as `configuration.yaml` from `rest_command:` to its end.
     Whisper's compose file adds only comments and `name: whisper`.
   - The 6 new variables were copied into `/opt/caddy/.env` from the live Caddyfile
     without showing them (backup `.env.before-repo`).
   - Caddy made the same JSON from the old Caddyfile and from the repo's, filled from
     `.env`: 227 lines each, byte for byte. So the single-quoted hash reaches Caddy
     untouched.
   - `docker compose config` gives the same project names as today, the repo's folders
     as full paths in the clone, read-only, and Whisper's volume as
     `whisper_whisper-data`.
   - Found: `/opt/caddy/.env` is root's alone, and Compose reads it as whoever runs it,
     so Caddy's `docker compose` commands need `sudo`. The README and comments now say
     so.
3. **Whisper from the clone.** Check: healthy; a spoken sentence still works.

   Done 2026-12-04, on the Pi: recreated from `pi/whisper` (`--force-recreate`, as its
   settings didn't change), healthy, `docker compose ls` shows the clone's compose
   file, and it listens on `127.0.0.1:10300` only. The old file is
   `/opt/whisper/compose.yaml.before-repo`. Said on the phone, "update tap one to hazy
   IPA from the library" answered "I couldn't find hazy ipa in the library".
4. **Caddy from the clone.** Check: each tap's page through its port, with the login;
   Home Assistant through 2723 as before; no new certificate requested (the log).

   Done 2026-12-04, on the Pi: recreated from `pi/caddy` with the image already there
   (no rebuild, so the same Caddy whose JSON was compared). Its log: started once, no
   errors, no certificate asked for. From the Pi, with no login: 2723 answers 200
   (Home Assistant), and 2724 to 2726 answer 401, so the taps still need the login.
   `docker compose ls` shows the clone's compose file; the old one is
   `/opt/caddy/compose.yaml.before-repo`. Left for your checks at the end: each tap's
   page through its port, with the login. Left for after the merge: deleting the old
   `Caddyfile` (readable by any user on the Pi, with the hash in it), the old
   `Dockerfile` and the `compose.yaml.before-repo` files.
5. **Home Assistant from the clone.**
   1. Move `custom_sentences` aside.
   2. Change `configuration.yaml`.
   3. Check the configuration.
   4. Start Home Assistant from the clone.
   
   Check: Developer tools > Assist matches the sentences; typing "update tap 1 to hazy
   ipa from the library" answers as before; a keg state, spoken.

   Done 2026-12-04, on the Pi:
   - The old `custom_sentences` is `custom_sentences.before-repo`, and
     `configuration.yaml` is backed up as `configuration.yaml.before-repo`. Its
     `rest_command:` and `intent_script:` are replaced by the two `packages` lines.
   - Home Assistant's configuration check, run in a throwaway container before the
     switch (so no second Home Assistant started), found no errors.
   - Recreated from `pi/home-assistant`: `docker compose ls` shows the clone's compose
     file, the container lists `davbar.yaml` in both mounted folders, and it answers
     200.
   - Its log has nothing from its configuration, `intent_script`, `rest_command` or
     `conversation`. Its Bluetooth scanner's errors were there before the switch too
     (136 in the run before), and DavBar doesn't use it.
   - Developer tools > Assist matched four test sentences to the right intent and
     slots: one for each intent, and a keg state with `yesterday`. Typed, "update tap
     1 to hazy ipa from the library" answered "I couldn't find hazy ipa in the
     library", so the package's action reached the voice service with the token.
   - The old file is `/opt/homeassistant/compose.yaml.before-repo`. Left for your
     checks at the end: a keg state, spoken.
6. **The pull request,** for you to merge. Afterwards the Pi's clone goes back to `master`,
   which then has the same files.

   From the pull request's review (2026-12-05), checked on the Pi:
   - Caddy now takes the browser's login (the `Authorization` header) off each request
     it passes to a tap (`header_up -Authorization`), so the taps never get it over
     plain http. Home Assistant's site keeps it, as that's its own login. Caddy's
     adapt check counted 3 logins checked and 3 headers taken off. Once recreated, it
     started with no errors and no new certificate, and without the login 2723 answers
     200 and 2724 to 2726 answer 401.
   - Melbourne time throughout:
     - The Pi itself was on `Europe/London`, and is now `Australia/Melbourne`, with
       NTP still keeping its clock right.
     - Home Assistant's own time zone was already `Australia/Melbourne`, set in the UI
       with none in `configuration.yaml`. In Developer tools > Template,
       `{{ today_at('07:00') }}` gives 07:00+11:00.
     - Whisper and Caddy now have `TZ` too. Caddy's image has no time zone data, so
       it ignored `TZ`, leaving UTC, until it got the Pi's (`/usr/share/zoneinfo`,
       read-only).
     - The Pi, Home Assistant, Whisper, Caddy and the voice service (as Node sees it)
       all show the same AEDT time.
     - `pi/README.md` has a Time zone section: where each is set, and that Docker's
       own log timestamps stay in UTC.
   - `pi/README.md`'s paths are now from the repo's root, matching what `git pull`
     lists.

   Your checks, 2026-12-06, both passed:
   - Through the proxy from your phone on mobile data, with the login: each tap's page
     loaded, the Library showed beers from all three taps, and Edit the picture on the
     tap loaded its picture. So the taps work with the login taken off before it
     reaches them.
   - By voice, "tap two just kicked" sent Keg empty to tap 2, dated 6 Dec in Melbourne
     time, and its beer went back afterwards.

## Not in this work

- Pinning the images: Home Assistant's `stable` and Caddy's `latest` still move.
- Fixed addresses for the taps in the router (DHCP reservations), so a tap's proxy port
  doesn't break if the router gives it a new address.
- `http:` with Caddy as a trusted proxy, unless the answer above says port 2723 needs it.
- Home Assistant's UI-made setup (the Whisper integration, the Assist pipeline,
  automations): its own backups keep those, and `docs/voice-service.md` has the steps.
- A download cache in the voice service's Dockerfile.

## Checked as it's built

- That Compose passes a single-quoted value with `$` in it from `.env` untouched (step 2,
  by the adapted JSON). It does.
- That Home Assistant reads mounted folders inside its mounted `/config`, from a clone in
  your home folder (step 5). It does.
