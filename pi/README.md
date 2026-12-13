# The Pi

What DavBar runs on the home's Raspberry Pi: Home Assistant with DavBar's sentences
and actions, Whisper for speech-to-text, the voice service, and Caddy, the proxy
that reaches the taps from outside the house. Everything here runs
from the Pi's clone of the repo (`~/dev/davbar`), so a new Pi can be set up again from
it. [The voice service](../docs/voice-service.md) explains how the parts work
together.

Each runs with `docker compose` in its own folder, from the repo's root:

| Folder | What |
| --- | --- |
| `pi/home-assistant/` | Home Assistant, with DavBar's sentences (`custom_sentences/en/davbar.yaml`) and actions (`packages/davbar.yaml`) |
| `pi/whisper/` | Whisper, speech-to-text for Assist |
| `pi/caddy/` | Caddy, with the DuckDNS plugin (`Dockerfile`) and its sites (`etc/Caddyfile`) |
| `app/voice-service/` | The voice service, which changes a tap's screen when asked |

Home Assistant reads DavBar's files straight from the clone, mounted read-only, so
whatever branch the clone is on is what it uses, once it reloads them. Trying a branch
before merging it is just switching to it.

## What stays on the Pi

The repo has no secrets, the home's name, or the taps' addresses. These stay on the
Pi, and are what to keep when moving to another machine, beside Home Assistant's own
backups (Settings > System > Backups):

| Where | What |
| --- | --- |
| `/opt/homeassistant/config` | Home Assistant's own state: `configuration.yaml`, `secrets.yaml`, what the UI set up (the Whisper integration, the Assist pipeline, its time zone), automations, its database and logs |
| `/opt/caddy/.env` | The DuckDNS token, the home's name, the taps' addresses and the login's hash |
| `/opt/caddy/data`, `/opt/caddy/config` | Caddy's certificates and account. Without them it asks for new certificates, which is fine now and then |
| Docker volume `whisper_whisper-data` | Whisper's model, which it downloads again if it's missing |
| `~/dev/davbar/app/voice-service/voice-service.env` | The voice service's token, the same as in `secrets.yaml` |

`/opt` is root's, so the files there are changed with `sudo`.

## Setting up a Pi

On a Pi with the newest 64-bit Raspberry Pi OS (Lite is enough):

1. The clone in `~/dev/davbar`, as in step 1 of the voice service's
   [Setting it up](../docs/voice-service.md#setting-it-up):
   `git clone https://github.com/ChromeQ/rapt-laser-keg-display.git ~/dev/davbar`.
2. Moving from another Pi: copy its `/opt/homeassistant/config` across first, with
   Home Assistant stopped on both (`sudo tar` keeps the files' owners), and its
   `/opt/caddy/.env`. Otherwise Home Assistant starts new, and the script makes
   `.env` for you to fill in.
3. Run the setup script, with `sudo`, from your own user:

   ```bash
   cd ~/dev/davbar
   sudo pi/setup.sh
   ```

It checks everything first and prints a report: `✓` done, `→` to change, `✗` for you
to fix, `☐` for you to do. If anything's marked `→`, it asks once, makes the changes,
saying each as it goes, and prints the report again. In order:

1. **The Pi:** its time zone, Melbourne's, with NTP. If they're missing: Docker, with
   Compose and Buildx, from Docker's own package source, which it adds as Docker's guide
   for Debian does, checking its signing key first; and Avahi from Raspberry Pi OS.
   Then Docker and Avahi running, and you in the `docker` group, from your next login.
2. **The voice service:** `voice-service.env`, readable only by you, with Home
   Assistant's token if it has one, otherwise a new one; then started and healthy.
3. **Home Assistant:** `/opt/homeassistant/config`, with any `custom_sentences` or
   `packages` folder of its own moved aside (`.before-setup`), as the clone's are
   mounted over them; started; the `packages` lines in `configuration.yaml` and the
   token in `secrets.yaml`; then its configuration check, and a restart.
4. **Whisper:** started and healthy. Its first start downloads its model.
5. **Caddy:** `/opt/caddy/.env` from `caddy.env.example`, readable only by root, with
   each value checked; with the login's hash empty, it asks for the taps' password
   and writes the hash. Then a check that its four sites are on the home's name and
   lead where `.env` says; started; and its ports answering.
6. **Left for you:** read from Home Assistant's files, what's still to do in its UI.

It stops where it needs something from you, and says what. Fix it and run it again:
whatever is done is skipped, and it never overwrites a value you've filled in. On a
new Pi, the first run stops at Caddy, having made `/opt/caddy/.env` and named what to
fill in (`sudoedit /opt/caddy/.env`; the comments say what each value is). Leave the
hash empty, and the next run asks for the password. Nothing secret is ever printed:
the tokens, the password and its hash, the home's name and the taps' addresses.

What it can't do, which its report marks `☐`:

- In Home Assistant's UI: its owner account and its time zone,
  `Australia/Melbourne` (see [Time zone](#time-zone)); then the Wyoming integration
  and the Assist pipeline (see [Whisper](../docs/voice-service.md#whisper) and
  [The Assist pipeline](../docs/voice-service.md#the-assist-pipeline)).
- The router forwards ports 2723 to 2726 to the Pi. Caddy reaches the taps by
  address, so a tap whose address changes needs its line in `.env` changed too, or
  better, a fixed address from the router.

It installs packages only on the 64-bit Raspberry Pi OS, which it knows by three
things: `ID=debian` in `/etc/os-release`, the `/etc/rpi-issue` file that Raspberry Pi's
images have, and arm64. Its report says whether it found them. It stops on the 32-bit
Raspberry Pi OS, for which Docker's own packages stopped at v28. On any other system, Docker with Compose and
Avahi have to be there already, and the rest works the same.

It leaves the Pi's network settings alone: its interfaces, routes, DNS and firewall
rules, and anything else running on it, such as a hotspot or VPN. Of the Pi's own
services, it only starts Docker and Avahi. Docker itself adds its own firewall rules
each time it starts. If the Pi also routes traffic, such as for a hotspot, turn on IP
forwarding in `/etc/sysctl.d` before the script installs Docker, or reboot afterwards.
When Docker starts with forwarding off, it turns forwarding on and drops forwarded
packets ([Docker on a router](https://docs.docker.com/engine/network/packet-filtering-firewalls/#docker-on-a-router)).
DavBar's containers all use the Pi's own network, so they don't rely on Docker's rules.

### Its tests

`pi/tests/run.sh` runs the script on any Linux, with no Docker: against a pretend Pi
in a temporary folder, with stand-ins for `docker`, `apt-get`, `systemctl` and the
others, which record what they're asked and answer as a Pi would. Each case also
checks that no secret shows. Run it, and `shellcheck pi/setup.sh`, after changing the
script:

```bash
bash pi/tests/run.sh
```

## Time zone

Everything on the Pi uses Melbourne's time, which is set in three places:

| Where | For | Set by |
| --- | --- | --- |
| The Pi | Its own time: `date`, and its logs (`journalctl`) | `sudo timedatectl set-timezone Australia/Melbourne`. `timedatectl` shows it, and that the clock is kept right (NTP) |
| Home Assistant | The home's time zone, which its automations and the times it shows use | Settings > System > Home information > Region > Time zone. It's Home Assistant's own setting, kept in `/opt/homeassistant/config`: the `TZ` in its compose file doesn't set it |
| Each container | The time zone its programs see, such as the date the voice service puts on Keg empty and Keg ready | `TZ: Australia/Melbourne` in each compose file |

Docker's own timestamps on each log line (`docker logs --timestamps`) stay in UTC
whatever the time zone. Whisper's log lines have no time of their own, and Caddy's
give it as a Unix time (`"ts"`), which has no time zone.

## Updating

```bash
cd ~/dev/davbar
git pull
```

Then, for what changed:

| Changed | Then |
| --- | --- |
| `pi/home-assistant/custom_sentences/` | Developer tools > Actions > Conversation: Reload |
| `pi/home-assistant/packages/` | Developer tools > YAML > Check configuration, then Restart |
| `pi/home-assistant/compose.yaml` | `docker compose up --detach` in `pi/home-assistant` |
| `pi/whisper/compose.yaml` | `docker compose up --detach` in `pi/whisper` |
| `pi/caddy/etc/Caddyfile` | `sudo docker compose restart caddy` in `pi/caddy` |
| `/opt/caddy/.env` (on the Pi, not from Git) | `sudo docker compose up --detach --force-recreate` in `pi/caddy` |
| `pi/caddy/Dockerfile` or `pi/caddy/compose.yaml` | `sudo docker compose up --build --detach` in `pi/caddy` |
| Anything in `app/` or `config/` | `docker compose up --build --detach` in `app/voice-service` (the voice service's [Updating it](../docs/voice-service.md#updating-it)) |

`git pull` lists the files it changed. The voice service is built from more than its
own folder: the web app's code for drawing lines and keg states is in it too, so a
change to the web app can need it built again. When unsure, build it: with nothing
changed it's quick.

A reboot doesn't do any of this. Docker starts each service again as it was:
Home Assistant and Caddy read their files from the clone again, but the voice service
and Caddy run the image built last. So after a `git pull`, a change that needs a build
still needs it.

Home Assistant's and Caddy's images (`stable`, `latest`) move: `docker compose pull`,
then `docker compose up --detach`, takes the newest Home Assistant, and
`sudo docker compose build --pull`, then `sudo docker compose up --detach`, the newest
Caddy.

## Checking the Pi

```bash
cd ~/dev/davbar
sudo pi/setup.sh --check
```

gives the same report as setting it up, and changes nothing. On a Pi that's set up,
nothing is marked `→` or `✗`, and it exits 0. Among its checks, each service must run
from the clone with the settings its compose file gives now. `docker compose ls` also
lists each running project with its compose file, each in `~/dev/davbar`.
