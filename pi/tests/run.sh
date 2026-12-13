#!/usr/bin/env bash
# Tests pi/setup.sh on a pretend Pi: a temporary folder stands in for /, and the
# stand-ins in pi/tests/fake answer for docker, apt-get, timedatectl, systemctl
# and the rest. So it needs no Pi, no Docker and no root. From the repo:
#
#   bash pi/tests/run.sh
#
# The checks run small bash -c scripts, whose $1 is theirs, not this file's
# shellcheck disable=SC2016

set -uo pipefail

TESTS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
REPO=$(cd "$TESTS/../.." && pwd -P)
ME=$(id -un)
PASSED=0
FAILED=0
CASE=''
FAILED_HERE=''
T=''
OUT=''
CODE=0

# What a test fills in, none of which may ever show
TOKEN=5e7a1c0ffee1234567890abcdef5e7a1c0ffee1234567890abcdef0011223344
DUCKDNS=0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b
HOME_NAME=secret-home.duckdns.org
TAP1=10.9.8.71:80
TAP2=10.9.8.72
TAP3=10.9.8.73:8080
LOGIN=tapper
PASSWORD=pour-me-one

# ---------------------------------------------------------------------------
# A pretend Pi

# A new Pi, with the 64-bit Raspberry Pi OS and nothing else on it, and a copy
# of the clone's files
new_pi() {
  T=$(cd "$(mktemp -d "${TMPDIR:-/tmp}/davbar-setup-test.XXXXXX")" && pwd -P)
  export STATE=$T/state DAVBAR_SETUP_ROOT=$T/root
  mkdir -p "$STATE/svc" "$T/bin" "$T/root/etc" "$T/root/opt" "$T/clone/pi" "$T/clone/app/voice-service"
  cp "$TESTS"/fake/* "$T/bin/"
  cp -r "$REPO/pi/setup.sh" "$REPO/pi/home-assistant" "$REPO/pi/whisper" "$REPO/pi/caddy" "$T/clone/pi/"
  cp "$REPO/app/voice-service/compose.yaml" "$REPO/app/voice-service/voice-service.env.example" \
    "$T/clone/app/voice-service/"
  printf 'ID=debian\nVERSION_CODENAME=trixie\n' > "$T/root/etc/os-release"
  # What Raspberry Pi's image builder writes, and plain Debian doesn't have
  printf 'Raspberry Pi reference 2025-11-24\nGenerated using pi-gen\n' > "$T/root/etc/rpi-issue"
  echo Etc/UTC > "$STATE/tz"
  echo yes > "$STATE/ntp"
  echo "$ME adm sudo" > "$STATE/groups"
  : > "$STATE/log"
}

# A Pi that's already set up, like today's
set_up_pi() {
  new_pi
  local config=$T/root/opt/homeassistant/config
  echo Australia/Melbourne > "$STATE/tz"
  echo "$ME adm sudo docker" > "$STATE/groups"
  touch "$STATE"/{installed-docker,active-docker,compose,buildx,unit-avahi-daemon,active-avahi-daemon,image-caddy-duckdns}

  printf 'VOICE_SERVICE_TOKEN=%s\n' "$TOKEN" > "$T/clone/app/voice-service/voice-service.env"
  chmod 600 "$T/clone/app/voice-service/voice-service.env"

  mkdir -p "$config/.storage" "$config/custom_sentences" "$config/packages"
  printf '%s\n' 'default_config:' '' '# The actions for DavBar, mounted from its repo (pi/README.md)' \
    'homeassistant:' '  packages: !include_dir_named packages' > "$config/configuration.yaml"
  printf 'some_password: welcome\ndavbar_voice_service_authorization: "Bearer %s"\n' "$TOKEN" > "$config/secrets.yaml"
  ha_state onboarding '{"done": ["user", "core_config", "analytics", "integration"]}'
  ha_state core.config '{"time_zone": "Australia/Melbourne"}'
  ha_state core.config_entries '{"entries": [{"domain": "wyoming"}, {"domain": "met"}]}'
  ha_state assist_pipeline.pipelines '{"items": [{"id": "p1", "stt_engine": "stt.faster_whisper"}], "preferred_item": "p1"}'

  mkdir -p "$T/root/opt/caddy/data" "$T/root/opt/caddy/config"
  install -m 600 "$T/clone/pi/caddy/caddy.env.example" "$T/root/opt/caddy/.env"
  fill_caddy_env
  set_env DAVBAR_TAPS_PASSWORD_HASH "'\$2a\$14\$$(printf '%s' "$PASSWORD" | sha256sum | cut -c1-53)'"

  local dir
  for dir in app/voice-service pi/home-assistant pi/whisper pi/caddy; do
    PATH="$T/bin:$PATH" docker compose -f "$T/clone/$dir/compose.yaml" up --detach
  done
  : > "$STATE/log"
}

# One of Home Assistant's own files, in .storage
ha_state() {
  printf '{"version": 1, "key": "%s", "data": %s}\n' "$1" "$2" \
    > "$T/root/opt/homeassistant/config/.storage/$1"
}

# Sets a value in the pretend /opt/caddy/.env, keeping its mode
set_env() {
  local file=$T/root/opt/caddy/.env
  NAME=$1 VALUE=$2 awk 'index($0, ENVIRON["NAME"] "=") == 1 { print ENVIRON["NAME"] "=" ENVIRON["VALUE"]; next } { print }' \
    "$file" > "$file.new"
  cat "$file.new" > "$file"
  rm "$file.new"
}

# Everything but the hash, as you'd fill it in
fill_caddy_env() {
  set_env DUCKDNS_API_TOKEN "'$DUCKDNS'"
  set_env DAVBAR_HOME_NAME "'$HOME_NAME'"
  set_env DAVBAR_TAP1_ADDRESS "'$TAP1'"
  set_env DAVBAR_TAP2_ADDRESS "'$TAP2'"
  set_env DAVBAR_TAP3_ADDRESS "'$TAP3'"
  set_env DAVBAR_TAPS_LOGIN "'$LOGIN'"
}

# Runs the script as sudo would, with $1 as what's typed in
run_setup() {
  local typed=$1
  shift
  OUT=$(cd "$T/clone" && PATH="$T/bin:$PATH" SUDO_USER=$ME bash pi/setup.sh "$@" <<< "$typed" 2>&1)
  CODE=$?
}

# Everything on the pretend Pi, to compare before and after
snapshot() {
  (cd "$T" && find root clone -type f -exec sha256sum {} + | sort)
  stat -c '%n %a' "$T/clone/app/voice-service/voice-service.env" "$T/root/opt/caddy/.env" 2> /dev/null
}

# ---------------------------------------------------------------------------
# Checks

begin() {
  CASE=$1
  FAILED_HERE=''
  printf '%s\n' "$CASE"
}
end() {
  if [[ -n $FAILED_HERE ]]; then
    printf '      Its output:\n'
    printf '%s\n' "$OUT" | sed 's/^/      | /'
  fi
  rm -rf "$T"
}
expect() {
  local what=$1
  shift
  if "$@"; then
    PASSED=$((PASSED + 1))
  else
    FAILED=$((FAILED + 1))
    FAILED_HERE=1
    printf '  ✗ %s\n' "$what"
  fi
}
says() { grep -qF -- "$1" <<< "$OUT"; }
never_says() { ! says "$1"; }
ran() { grep -qE -- "$1" "$STATE/log"; }
never_ran() { ! ran "$1"; }
exits() { [[ $CODE == "$1" ]]; }
mode() { [[ $(stat -c %a "$1") == "$2" ]]; }
same() { [[ $1 == "$2" ]]; }
voice_token() { sed -n 's/^VOICE_SERVICE_TOKEN=//p' "$T/clone/app/voice-service/voice-service.env"; }
ha_secret() { sed -n 's/^davbar_voice_service_authorization: "Bearer \(.*\)"$/\1/p' "$T/root/opt/homeassistant/config/secrets.yaml"; }
hash_written() { [[ $(caddy_value DAVBAR_TAPS_PASSWORD_HASH) =~ ^\$2a\$14\$.{53}$ ]]; }
caddy_value() { sed -n "s/^$1='\\(.*\\)'\$/\\1/p" "$T/root/opt/caddy/.env"; }
# Nothing private in the output: the tokens, the home's name, the taps'
# addresses, the login, the password and its hash
nothing_private() {
  local value
  for value in "$TOKEN" "$DUCKDNS" "$HOME_NAME" "$TAP1" "$TAP2" "$TAP3" "$LOGIN" "$PASSWORD" "$@"; do
    if [[ -n $value ]] && says "$value"; then
      printf '    (it showed a private value)\n'
      return 1
    fi
  done
}
changed_nothing() {
  never_ran 'docker compose .* (up|restart|build)' && never_ran '^apt-get' && never_ran '^usermod' &&
    never_ran 'timedatectl set-' && never_ran 'systemctl enable'
}

# ---------------------------------------------------------------------------
# The cases

begin "A new Pi: the first run sets up all but Caddy, and names what to fill in"
new_pi
run_setup y
expect "it exits 1, waiting for .env" exits 1
expect "it sees the 64-bit Raspberry Pi OS" says '✓ The 64-bit Raspberry Pi OS'
expect "it installs Avahi from Raspberry Pi OS, without its extras" ran '^apt-get .*install --yes --no-install-recommends avahi-daemon$'
expect "it checks Docker's signing key" ran '^gpg .*--show-keys'
expect "it keeps the key, readable by apt" mode "$T/root/etc/apt/keyrings/docker.asc" 644
expect "it adds Docker's package source, as Docker's guide does" same "$(cat "$T/root/etc/apt/sources.list.d/docker.sources" 2> /dev/null)" \
  "$(printf '%s\n' 'Types: deb' 'URIs: https://download.docker.com/linux/debian' 'Suites: trixie' 'Components: stable' 'Architectures: arm64' 'Signed-By: /etc/apt/keyrings/docker.asc')"
expect "it installs Docker, Compose and Buildx from it, without their extras" ran '^apt-get .*install --yes --no-install-recommends docker-ce docker-ce-cli containerd.io docker-compose-plugin docker-buildx-plugin$'
expect "it sets Melbourne time" ran '^timedatectl set-timezone Australia/Melbourne$'
expect "it adds you to the docker group" ran "^usermod -aG docker $ME\$"
expect "voice-service.env has a 64-character token" [ "$(voice_token | wc -c)" -eq 65 ]
expect "only you can read voice-service.env" mode "$T/clone/app/voice-service/voice-service.env" 600
expect "secrets.yaml has the same token" same "$(ha_secret)" "$(voice_token)"
expect "configuration.yaml loads the packages" grep -q '^  packages: !include_dir_named packages$' "$T/root/opt/homeassistant/config/configuration.yaml"
expect "Home Assistant's own lines are kept" grep -q '^default_config:$' "$T/root/opt/homeassistant/config/configuration.yaml"
expect "it checks Home Assistant's configuration, then restarts it" ran 'check_config'
expect "…and restarts it" ran 'home-assistant/compose.yaml restart homeassistant'
expect "it starts the voice service, Home Assistant and Whisper" \
  bash -c 'grep -q "voice-service/compose.yaml up" "$1" && grep -q "home-assistant/compose.yaml up" "$1" && grep -q "whisper/compose.yaml up" "$1"' _ "$STATE/log"
expect "it makes /opt/caddy/.env, readable only by root" mode "$T/root/opt/caddy/.env" 600
expect "it names the values to fill in" says 'DAVBAR_HOME_NAME is empty'
expect "it doesn't start Caddy yet" never_ran 'caddy/compose.yaml up'
expect "it lists the owner account as yours" says "☐ Make Home Assistant's owner account"
expect "no token shows" nothing_private "$(voice_token)"

begin "…and filled in, the second run asks for the password, writes its hash and starts Caddy"
fill_caddy_env
: > "$STATE/log"
run_setup "$(printf 'y\n%s\n%s' "$PASSWORD" "$PASSWORD")"
expect "it exits 0" exits 0
expect "it builds Caddy's image" ran 'caddy/compose.yaml build'
expect "the hash is written, in single quotes" hash_written
expect ".env is still readable only by root" mode "$T/root/opt/caddy/.env" 600
expect "it starts Caddy" ran 'caddy/compose.yaml up'
expect "it checks the ports" says '2723 answers 200 (Home Assistant), and 2724 to 2726 answer 401'
expect "its part is done" says "This script's part is done"
expect "nothing private shows" nothing_private "$(voice_token)" "$(caddy_value DAVBAR_TAPS_PASSWORD_HASH)"
: > "$STATE/log"
run_setup ''
expect "a third run has nothing to change" says 'Nothing to change.'
expect "…and changes nothing" changed_nothing
end

begin "A new Pi, --check: reports what it would do, and changes nothing"
new_pi
before=$(snapshot)
run_setup '' --check
expect "it exits 1" exits 1
expect "it says it's checking only" says 'Checking only: nothing is changed'
expect "it would install Avahi" says '→ Install avahi-daemon, from Raspberry Pi OS'
expect "it would add Docker's package source" says "→ Add Docker's package source (https://download.docker.com/linux/debian), checking its signing key"
expect "it would install Docker" says '→ Install docker-ce docker-ce-cli containerd.io docker-compose-plugin docker-buildx-plugin, from Docker'
expect "it downloads nothing" never_ran '^curl .*download.docker.com'
expect "it would start Home Assistant once Docker is there" says '→ Start Home Assistant from this clone, once Docker is there'
expect "it would make /opt/caddy/.env" says '→ Make /opt/caddy/.env from caddy.env.example'
expect "it changes nothing" changed_nothing
expect "every file is as it was" same "$(snapshot)" "$before"
end

begin "A Pi that's already set up: --check is all done, and a run changes nothing"
set_up_pi
before=$(snapshot)
run_setup '' --check
expect "--check exits 0" exits 0
expect "--check says everything is set up" says 'Everything is set up.'
expect "--check sees the 64-bit Raspberry Pi OS" says '✓ The 64-bit Raspberry Pi OS'
expect "--check has nothing to change or fix" bash -c '! grep -qE "^  (→|✗|☐)" <<< "$1"' _ "$OUT"
expect "it checks Caddy's sites" says "Its 4 sites are on the home's name"
expect "it checks Home Assistant's mounts" says "It sees DavBar's sentences and actions in this clone"
run_setup ''
expect "a run exits 0" exits 0
expect "a run has nothing to change" says 'Nothing to change.'
expect "a run changes nothing" changed_nothing
expect "every file is as it was" same "$(snapshot)" "$before"
expect "nothing private shows" nothing_private
end

begin "A service running from elsewhere is started from the clone"
set_up_pi
echo /opt/whisper > "$STATE/svc/whisper.wd"
run_setup '' --check
expect "--check would start it from the clone" says '→ Start Whisper from this clone, with its settings now'
run_setup y
expect "a run starts it from the clone" ran 'whisper/compose.yaml up --detach'
expect "only Whisper is started" bash -c '[[ $(grep -c "compose.yaml up" "$1") == 1 ]]' _ "$STATE/log"
expect "it exits 0" exits 0
end

begin "A restored Home Assistant's token is given to the voice service"
set_up_pi
sed -i "s/Bearer $TOKEN/Bearer 99887766554433221100ffeeddccbbaa99887766554433221100ffeeddccbbaa/" \
  "$T/root/opt/homeassistant/config/secrets.yaml"
run_setup y
expect "it says why" says "Give voice-service.env Home Assistant's token, which differs from its own"
expect "voice-service.env has Home Assistant's token" same "$(voice_token)" 99887766554433221100ffeeddccbbaa99887766554433221100ffeeddccbbaa
expect "only you can still read it" mode "$T/clone/app/voice-service/voice-service.env" 600
expect "the voice service restarts with it" ran 'voice-service/compose.yaml up --detach'
expect "it exits 0" exits 0
expect "neither token shows" nothing_private 99887766554433221100ffeeddccbbaa99887766554433221100ffeeddccbbaa
end

begin "A new token restarts the voice service, even if Compose's hash misses the env file"
set_up_pi
touch "$STATE/hash-ignores-env"
PATH="$T/bin:$PATH" docker compose -f "$T/clone/app/voice-service/compose.yaml" up --detach
: > "$STATE/log"
sed -i "s/Bearer $TOKEN/Bearer 99887766554433221100ffeeddccbbaa99887766554433221100ffeeddccbbaa/" \
  "$T/root/opt/homeassistant/config/secrets.yaml"
run_setup y
expect "it restarts the voice service with it" says '→ Restart the voice service, with its new settings'
expect "…by asking Compose" ran 'voice-service/compose.yaml up --detach'
expect "it exits 0" exits 0
end

begin "configuration.yaml with its own homeassistant: section is left for you to change"
set_up_pi
printf '%s\n' 'default_config:' 'homeassistant:' '  name: Home' > "$T/root/opt/homeassistant/config/configuration.yaml"
before=$(sha256sum < "$T/root/opt/homeassistant/config/configuration.yaml")
run_setup y --yes
expect "it says where the line goes" says 'configuration.yaml has its own homeassistant: section'
expect "configuration.yaml is unchanged" same "$(sha256sum < "$T/root/opt/homeassistant/config/configuration.yaml")" "$before"
expect "Home Assistant isn't restarted" never_ran 'restart homeassistant'
expect "it exits 1" exits 1
end

begin "A failed configuration check leaves Home Assistant as it was"
set_up_pi
printf 'default_config:\n' > "$T/root/opt/homeassistant/config/configuration.yaml"
touch "$STATE/ha-check-fails"
run_setup y
expect "it says so" says "configuration check found a problem, so these changes were undone, and it wasn't restarted"
expect "configuration.yaml is put back" same "$(cat "$T/root/opt/homeassistant/config/configuration.yaml")" 'default_config:'
expect "no copies are left behind" bash -c '! ls "$1" | grep -q setup-run' _ "$T/root/opt/homeassistant/config"
expect "a check afterwards still has the change to make" bash -c 'cd "$1/clone" && PATH="$1/bin:$PATH" SUDO_USER=$2 bash pi/setup.sh --check | grep -q "→ Add DavBar.s packages to configuration.yaml"' _ "$T" "$ME"
expect "Home Assistant isn't restarted" never_ran 'restart homeassistant'
expect "Whisper and Caddy wait for it" never_ran 'whisper/compose.yaml up'
expect "it exits 1" exits 1
end

begin "Home Assistant's own sentences are moved aside, not hidden"
set_up_pi
mkdir -p "$T/root/opt/homeassistant/config/custom_sentences/en"
echo 'language: en' > "$T/root/opt/homeassistant/config/custom_sentences/en/mine.yaml"
run_setup y
expect "it says so" says 'Move its own custom_sentences folder aside, to custom_sentences.before-setup'
expect "they're in custom_sentences.before-setup" test -f "$T/root/opt/homeassistant/config/custom_sentences.before-setup/en/mine.yaml"
expect "the empty packages folder stays" test -d "$T/root/opt/homeassistant/config/packages"
end

begin "Each wrong value in /opt/caddy/.env is named, and not shown"
set_up_pi
set_env DUCKDNS_API_TOKEN "'not-a-token'"
set_env DAVBAR_HOME_NAME "'secret-home.example.com'"
set_env DAVBAR_TAP2_ADDRESS "'secret-tap2.local'"
set_env DAVBAR_TAPS_LOGIN "'two words'"
set_env DAVBAR_TAPS_PASSWORD_HASH "'plain-text-password'"
run_setup '' --check
expect "it exits 1" exits 1
expect "the DuckDNS token" says "DUCKDNS_API_TOKEN doesn't look like DuckDNS's token"
expect "the home's name" says "DAVBAR_HOME_NAME doesn't look like the home's DuckDNS name"
expect "tap 2's address" says "DAVBAR_TAP2_ADDRESS doesn't look like tap 2's address"
expect "the login" says "DAVBAR_TAPS_LOGIN doesn't look like the user name"
expect "the hash" says "DAVBAR_TAPS_PASSWORD_HASH doesn't look like a bcrypt hash"
expect "tap 1 and 3 are fine" bash -c '! grep -qE "DAVBAR_TAP(1|3)_ADDRESS" <<< "$1"' _ "$OUT"
expect "none of them shows" nothing_private not-a-token secret-home.example.com secret-tap2.local 'two words' plain-text-password
end

begin "Caddy isn't started if its sites aren't as expected"
set_up_pi
touch "$STATE/adapt-unlogged"
rm "$STATE/svc/caddy.running"
run_setup y
expect "it says which check failed" says '2 sites keep the login from the tap, not 3'
expect "it doesn't start Caddy" never_ran 'caddy/compose.yaml up'
expect "it exits 1" exits 1
end

begin "Two different passwords: no hash is written"
set_up_pi
set_env DAVBAR_TAPS_PASSWORD_HASH ''
run_setup "$(printf 'y\nfirst-try-x1\nsecond-try-x2')"
expect "it says so" says 'The two passwords differ, so no hash was written'
expect "the hash is still empty" same "$(grep '^DAVBAR_TAPS_PASSWORD_HASH=' "$T/root/opt/caddy/.env")" 'DAVBAR_TAPS_PASSWORD_HASH='
expect "it exits 1" exits 1
expect "neither shows" nothing_private first-try-x1 second-try-x2
end

begin "Docker as a snap stops it"
new_pi
touch "$STATE/snap-docker"
run_setup '' --check
expect "it says so" says 'Docker is installed as a snap'
expect "it exits 1" exits 1
end

begin "Not Raspberry Pi OS, and no Docker: it says what to install"
new_pi
echo 'ID=fedora' > "$T/root/etc/os-release"
run_setup y
expect "it names what's missing" says 'Missing: docker-ce docker-ce-cli containerd.io docker-compose-plugin docker-buildx-plugin avahi-daemon'
expect "it says it installs only on the 64-bit Raspberry Pi OS" says 'installs packages only on the 64-bit Raspberry Pi OS'
expect "it installs nothing" never_ran '^apt-get'
expect "it exits 1" exits 1
end

begin "Plain Debian, without Raspberry Pi OS's marker: it installs nothing"
new_pi
rm "$T/root/etc/rpi-issue"
run_setup y
expect "it says it's not the 64-bit Raspberry Pi OS" says '· Not the 64-bit Raspberry Pi OS, so this installs no packages here'
expect "it names what's missing" says 'Missing: docker-ce docker-ce-cli containerd.io docker-compose-plugin docker-buildx-plugin avahi-daemon'
expect "it says it installs only on the 64-bit Raspberry Pi OS" says 'installs packages only on the 64-bit Raspberry Pi OS'
expect "it installs nothing" never_ran '^apt-get'
expect "it downloads nothing" never_ran '^curl .*download.docker.com'
expect "it adds no package source" [ ! -e "$T/root/etc/apt/sources.list.d/docker.sources" ]
expect "it exits 1" exits 1
end

begin "Raspberry Pi OS's marker, but not arm64: it installs nothing"
new_pi
echo amd64 > "$STATE/arch"
run_setup y
expect "it says it's not the 64-bit Raspberry Pi OS" says '· Not the 64-bit Raspberry Pi OS, so this installs no packages here'
expect "it installs nothing" never_ran '^apt-get'
expect "it adds no package source" [ ! -e "$T/root/etc/apt/sources.list.d/docker.sources" ]
expect "it exits 1" exits 1
end

begin "The 32-bit Raspberry Pi OS stops it"
new_pi
printf 'ID=raspbian\nVERSION_CODENAME=trixie\n' > "$T/root/etc/os-release"
run_setup y
expect "it says it needs the 64-bit one" says "This is the 32-bit Raspberry Pi OS, which Docker's own packages stopped at v28"
expect "…and what to do" says "Put the 64-bit Raspberry Pi OS on the SD card"
expect "it installs nothing" never_ran '^apt-get'
expect "it exits 1" exits 1
end

begin "Docker's signing key isn't the one expected: nothing from Docker is installed"
new_pi
touch "$STATE/docker-key-wrong"
run_setup y
expect "it says so" says "Docker's signing key isn't the one expected, so nothing from Docker was installed"
expect "it keeps no key" [ ! -e "$T/root/etc/apt/keyrings/docker.asc" ]
expect "it adds no package source" [ ! -e "$T/root/etc/apt/sources.list.d/docker.sources" ]
expect "it installs nothing from Docker" never_ran 'install .*docker-ce'
expect "it stops before the voice service" never_ran 'voice-service/compose.yaml up'
expect "it exits 1" exits 1
end

begin "Docker's package source already there isn't added again"
new_pi
mkdir -p "$T/root/etc/apt/sources.list.d"
echo 'deb [signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/debian trixie stable' \
  > "$T/root/etc/apt/sources.list.d/docker.list"
run_setup y
expect "it doesn't download Docker's key" never_ran '^curl .*download.docker.com'
expect "it adds no second source" [ ! -e "$T/root/etc/apt/sources.list.d/docker.sources" ]
expect "it installs Docker from the one there" ran 'install --yes --no-install-recommends docker-ce '
end

begin "Answering no changes nothing"
new_pi
before=$(snapshot)
run_setup n
expect "it says so" says 'Nothing was changed.'
expect "it changes nothing" changed_nothing
expect "every file is as it was" same "$(snapshot)" "$before"
expect "it exits 1" exits 1
end

begin "Without sudo, it stops"
new_pi
echo 1000 > "$STATE/uid"
run_setup '' --check
expect "it says to use sudo" says 'Run it with sudo'
expect "it exits 2" exits 2
end

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[[ $FAILED == 0 ]]
