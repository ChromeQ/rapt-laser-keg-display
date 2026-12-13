# The Pi's setup script plan

## Goal

Setting up a new or rebuilt Pi takes one script instead of the steps in
`pi/README.md`. You make the deploy key and the clone, then run `sudo pi/setup.sh`.
It installs what's missing, makes the files with secrets in them (or tells you which
values to fill in), and starts everything from the clone. Then it checks the Pi the way
we checked it by hand while moving the Pi's files into the repo. Afterwards, only the
steps that can't be scripted are left: Home Assistant's UI, and the router.

`sudo pi/setup.sh --check` gives the same report and changes nothing, so it also
checks a Pi that's already set up.

## Decisions (2026-12-06)

1. You're the one who runs it, on a Pi with the newest 64-bit Raspberry Pi OS, as
   today's Pi has. It installs packages only there: Docker (`docker-ce`,
   `docker-ce-cli`, `containerd.io`, `docker-compose-plugin`, `docker-buildx-plugin`)
   from Docker's own package source, as today's Pi has it, and `avahi-daemon` from
   Raspberry Pi OS. On any other system, Docker has to be there already, and the rest
   works the same.

   This first said Ubuntu Server, from "I will always probably use ubuntu latest
   version". That was about your laptop: the Pi stays on Raspberry Pi OS, so this was
   changed the same day (step 4).
2. From the plan to the pull request with as little from you as possible: you run it on
   the Pi only at the end, for the checks in step 5.

## Design

### Using it

```bash
cd ~/dev/davbar
sudo pi/setup.sh            # shows what it would change, asks, then does it
sudo pi/setup.sh --check    # the same report, changing nothing
sudo pi/setup.sh --yes      # doesn't ask
```

1. It checks everything first and prints a report: `✓` done, `→` to do, `✗` a problem
   for you to fix.
2. If there's nothing to do, it says so and stops, having changed nothing.
3. Otherwise it asks once, makes the changes, saying each as it goes, then prints the
   report again.

The exit code is 0 when everything's done, and 1 when something's left to do or fix.

It's safe to run again at any time: whatever is done is skipped, and it never overwrites
a value you've filled in. When it stops for something from you, you fix it and run it
again.

### What it does, in order

1. **The Pi:**
   - the time zone, `Australia/Melbourne`, with NTP keeping the clock right;
   - on Raspberry Pi OS, the packages above if they're missing. Docker's package
     source is added as Docker's guide for Debian does, after checking its signing
     key's fingerprint. It stops if Docker is installed as a snap, which can't reach
     `/opt`, or on the 32-bit Raspberry Pi OS;
   - Docker and Avahi running;
   - you in the `docker` group, which takes effect at your next login.
2. **The voice service:**
   - `voice-service.env`, readable only by you, with a token;
   - the token is Home Assistant's if its `secrets.yaml` already has one (a copied or
     restored Home Assistant); otherwise a new one. If the two differ, Home
     Assistant's wins, as after restoring a backup, and the service restarts with it;
   - started from the clone, waiting until it's healthy.
3. **Home Assistant:**
   - `/opt/homeassistant/config`;
   - any `custom_sentences` or `packages` folder with files in it moved aside first
     (`.before-setup`). Today's Pi has empty ones, which the mounts sit on;
   - started from the clone. A new Home Assistant makes its configuration as it starts,
     so the script waits for `configuration.yaml`;
   - the two `packages` lines added to `configuration.yaml`. If it already has a
     `homeassistant:` section, it stops and says where to add them by hand, rather than
     editing YAML it can't read;
   - the token line added to `secrets.yaml`;
   - after either change, Home Assistant's configuration check in a throwaway container,
     then a restart.
4. **Whisper:** started from the clone, waiting until it's healthy. The first start
   downloads its model, so it waits up to 15 minutes.
5. **Caddy:**
   - `/opt/caddy/data` and `/opt/caddy/config`;
   - `/opt/caddy/.env` from the example, readable only by root;
   - checks each value without showing it: the DuckDNS token's form, a `.duckdns.org`
     name, each tap as an address with an optional port, a login with no spaces, and
     a bcrypt hash. While any value but the hash is empty or wrong, it stops and names
     them;
   - with the hash empty, it asks for the taps' password twice and writes the hash, so
     `hash-password` is never run by hand;
   - Caddy's adapt check, as before, comparing rather than printing: four sites on the
     home's name, each leading where `.env` says, three with the login, and three
     taking the login off before the tap;
   - started from the clone, then 2723 answering 200, and 2724 to 2726 answering 401
     without the login. A new Pi waits up to 3 minutes for its certificates.
6. **What's left for you:**
   - from Home Assistant's own files, whether you still need its owner account, its
     time zone, the Wyoming integration and an Assist pipeline with speech-to-text;
   - the router's ports;
   - for information, what keeps the DuckDNS name pointing at the home: Home
     Assistant's DuckDNS integration, a cron job, or nothing found on the Pi (then
     probably the router).

### "Running from the clone"

A service is up to date when its container is running, came from the clone's folder
(Compose's `working_dir` label), and has the settings the clone's compose file gives now
(its `config-hash` label against `docker compose config --hash`). Otherwise the script
runs `docker compose up --detach`, which only recreates what changed.

That also moves a service that still runs from an old folder, such as `/opt`, to the
clone. It never builds an image that's already there: Compose builds only one that's
missing, so a run never pulls a newer Caddy without asking.

### Never shown

The token, the DuckDNS token, the home's name, the taps' addresses, the login and its
hash and the password are never printed. They're compared inside the script, and only
the result is printed. The tests check the output for each of them.

### Also in this work

- Caddy's compose file builds with host networking, like the voice service's. Today's
  Pi can't download anything over Docker's bridge network, so `pi/README.md`'s
  `docker compose build --pull` for a newer Caddy would fail there. Compose leaves
  `build` out of the settings it compares, so this doesn't recreate Caddy.
- `caddy.env.example`'s values become empty, with the form of each in its comment, so
  an unfilled value can't be mistaken for a real one.

### Testing it without a Pi

The laptop can't run Docker. `pi/tests/run.sh` runs the script against a pretend Pi:
- a temporary folder stands in for `/` (`DAVBAR_SETUP_ROOT`, the script's only test
  setting);
- stand-ins for `docker`, `apt-get`, `timedatectl`, `systemctl`, `usermod`, `snap`,
  `curl`, `gpg`, `dpkg`, `id` and `sleep` record what they're asked and answer as a Pi
  would.

Its cases:
- a new Pi, run twice, filling `.env` and typing the password between runs;
- a Pi that's already set up, which `--check` and a real run must both leave unchanged;
- a restored Home Assistant whose token differs;
- a `homeassistant:` section already there;
- Docker as a snap;
- not Raspberry Pi OS, with no Docker; the 32-bit Raspberry Pi OS;
- Docker's signing key not the one expected; Docker's package source already there;
- each `.env` value wrong in turn.

Every case also checks that no secret shows. `shellcheck` checks the script.

## Steps

1. **The script and its tests.** `pi/setup.sh` and `pi/tests/`. Check: `shellcheck`
   is clean, and every test passes.

   Done 2026-12-06. `shellcheck` is clean, and `pi/tests/run.sh` passes 98 checks in 17
   cases. `caddy.env.example`'s empty values came into this step from step 2, because
   the tests fill `.env` from it and the old example hash was rightly refused. Found
   by the tests and fixed:
   - after a failed configuration check, the lines it added stayed in
     `configuration.yaml` and `secrets.yaml`, so the next run thought they were done.
     Now they're taken back out, and Home Assistant isn't restarted;
   - a service whose env file the run changes is now always given to Compose, rather
     than trusting its config hash to have seen the change.

   Beyond the cases above, the tests cover: a service running from another folder,
   a failed configuration check, Home Assistant's own sentences moved aside, Caddy's
   sites not as expected, two different passwords, answering no, and running
   without `sudo`.
2. **Caddy's build network and example, and the docs.** `pi/README.md`'s Setting up a
   Pi becomes the script, plus what it can't do. Checking the Pi becomes `--check`.
   `docs/voice-service.md`'s setup steps and its token line point to it. Check: the
   tests still pass, and nothing in the docs still says to do by hand what the script
   does.

   Done 2026-12-06. Caddy builds with `network: host`. `pi/README.md`'s Setting up a Pi
   is now the script, what it does, and what's left; Checking the Pi is `--check`, and
   the paragraph about the old `compose.yaml.before-repo` files went, as they were
   deleted after the last work. `docs/voice-service.md`'s steps 3 and 4 became one
   step, the script, and its token line and Whisper's start point to it, as do
   `voice-service.env.example` and the README's line for the Pi. The script also
   checks for `python3` and `curl`, which its own checks use. The tests still pass
   (98), and the only commands left in the docs for what the script does are the
   examples' "by hand" notes.
3. **The pull request,** with your checks on the Pi in step 5 as its checklist.

   Done 2026-12-06: [#9](https://github.com/ChromeQ/davbar/pull/9).

   After review: the packages are installed without their recommended extras, which
   for Docker include `ubuntu-fan`, a networking package. `pi/README.md` now says the
   script leaves the Pi's network alone, and how Docker treats a Pi that routes
   traffic (the Pi also runs a hotspot and VPN). Checked that all four packages are
   published for 26.04 on arm64.
4. **Raspberry Pi OS, not Ubuntu** (decision 1). Packages are installed only on the
   64-bit Raspberry Pi OS: Docker from Docker's own
   package source, rather than Debian's older `docker.io` (26.1) and `docker-compose`
   (2.26), and the rest from Raspberry Pi OS. The source is added as Docker's guide for
   Debian does, but only after its key's fingerprint matches Docker's release key
   (`9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88`, checked 2026-12-06). An
   existing Docker source, as on today's Pi, is used rather than added again. The
   32-bit Raspberry Pi OS stops it, as Docker's own packages for it stopped at v28.

   Done 2026-12-06. The tests pass 118 checks in 20 cases. The new cases: not
   Raspberry Pi OS, the 32-bit one, a key that isn't Docker's, and a source already
   there. Making the key check always pass fails 5 of them.

   After the second review: `ID=debian` alone also matched plain Debian, so the
   script now needs three things: `ID=debian`, `/etc/rpi-issue`, and arm64 from
   `dpkg --print-architecture`. `/etc/rpi-issue` is written by Raspberry Pi's image
   builder (pi-gen's `export-image/05-finalise`, checked 2026-12-06). The report says
   "✓ The 64-bit Raspberry Pi OS", or that it isn't, so your `--check` on today's Pi
   tests the marker on real hardware. Two new cases: plain Debian, and the marker
   without arm64. Each makes no apt changes, and dropping either half of the check
   fails its case. 131 checks in 22 cases.
5. **Your checks on today's Pi** (Raspberry Pi OS, already set up):
   1. `git fetch && git switch feature/pi-setup-script` in the clone;
   2. `sudo pi/setup.sh --check`: everything `✓`, including "The 64-bit Raspberry Pi
      OS", apart from anything it finds that we didn't know about. Fix any of those
      first;
   3. `sudo pi/setup.sh`: "Nothing to change";
   4. afterwards, the clone goes back to `master` once it's merged.

   A run on a blank SD card is the only full test of a new Pi. It's optional, and
   otherwise happens the day it's needed.

## Not in this work

- Updating: `pi/README.md`'s Updating table stays as it is.
- Home Assistant's UI steps. Its onboarding and integrations have no supported way to be
  scripted before it has an owner account.
- The deploy key and the clone, which have to come before the script.
- Restoring Home Assistant's backups, which its own UI does.
- Any system other than the 64-bit Raspberry Pi OS for installing packages.
