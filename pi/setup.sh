#!/usr/bin/env bash
# Sets up DavBar's Raspberry Pi from this clone of the repo, or checks that it's
# set up (pi/README.md#setting-up-a-pi). With sudo, from your own user:
#
#   sudo pi/setup.sh            # shows what it would change, asks, then does it
#   sudo pi/setup.sh --check    # the same report, changing nothing
#   sudo pi/setup.sh --yes      # doesn't ask
#
# It's safe to run again: whatever is done is skipped, and a value you've filled
# in is never overwritten. It never prints a token, the taps' password or its
# hash, the home's name or the taps' addresses: it compares them, and prints only
# the result.
#
# It installs packages only on the 64-bit Raspberry Pi OS: Docker from Docker's
# own package source, and the rest from Raspberry Pi OS. Elsewhere, Docker with
# Compose, and Avahi, have to be there already.

set -Eeuo pipefail
shopt -s inherit_errexit

# Only pi/tests sets this: a folder standing in for /, for a pretend Pi
ROOT=${DAVBAR_SETUP_ROOT:-}

TIME_ZONE=Australia/Melbourne
CLONE=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
VOICE_DIR=$CLONE/app/voice-service
VOICE_ENV=$VOICE_DIR/voice-service.env
HA_DIR=$CLONE/pi/home-assistant
HA_CONFIG=$ROOT/opt/homeassistant/config
WHISPER_DIR=$CLONE/pi/whisper
CADDY_DIR=$CLONE/pi/caddy
CADDY_OPT=$ROOT/opt/caddy
CADDY_ENV=$CADDY_OPT/.env
CADDY_IMAGE=caddy-duckdns:local
APT_DIR=$ROOT/etc/apt
DOCKER_REPO=https://download.docker.com/linux/debian
DOCKER_KEY=$APT_DIR/keyrings/docker.asc
DOCKER_SOURCE=$APT_DIR/sources.list.d/docker.sources
# Docker's release key ("Docker Release (CE deb)"), checked before it's trusted
DOCKER_KEY_FINGERPRINT=9DC858229FC7DD38854AE2D88D81803C0EBFCD88
WANT_CODES='2723:200 2724:401 2725:401 2726:401'
# shellcheck disable=SC2016  # a pattern, with $ meant literally
BCRYPT='^\$2[aby]?\$[0-9]{2}\$[./A-Za-z0-9]{53}$'
PI_USER=

# ---------------------------------------------------------------------------
# Reporting

MODE=check     # check: only report; apply: make the changes
TODO=0         # changes this script would make (→)
PROBLEMS=0     # what it can't fix by itself (✗)
LEFT=0         # steps only you can do (☐)
STOP=          # set when a step can't go on
SECTION=
SHOWN=

section() {
  SECTION=$1
  SHOWN=
  if [[ $MODE == check ]]; then show_section; fi
}
show_section() {
  if [[ -z $SHOWN ]]; then
    printf '\n%s\n' "$SECTION"
    SHOWN=1
  fi
}
ok() {
  if [[ $MODE == check ]]; then printf '  ✓ %s\n' "$*"; fi
}
# A change. In a check it's reported and the caller skips it (status 1); in a run
# it's said, and the caller makes it (status 0).
will() {
  show_section
  printf '  → %s\n' "$*"
  if [[ $MODE == check ]]; then
    TODO=$((TODO + 1))
    return 1
  fi
}
# For a change that can only be reported: what the check expects to do later
later() {
  if [[ $MODE == check ]]; then will "$@" || true; fi
}
problem() {
  show_section
  printf '  ✗ %s\n' "$*"
  PROBLEMS=$((PROBLEMS + 1))
}
# A problem the step can't go on from
blocked() {
  problem "$@"
  STOP=1
}
detail() { printf '    %s\n' "$*"; }
note() {
  if [[ $MODE == apply ]]; then printf '    %s\n' "$*"; fi
}
left() {
  if [[ $MODE == check ]]; then
    printf '  ☐ %s\n' "$*"
    LEFT=$((LEFT + 1))
  fi
}
info() {
  if [[ $MODE == check ]]; then printf '  · %s\n' "$*"; fi
}
# A path as it is on the Pi, and one inside the clone
shown() { printf '%s' "${1#"$ROOT"}"; }
rel() { printf '%s' "${1#"$CLONE"/}"; }

# shellcheck disable=SC2329  # called by the trap below
on_error() {
  printf '\n  ✗ Stopped: "%s" failed (pi/setup.sh, line %s)\n' "$2" "$1" >&2
}
trap 'on_error "$LINENO" "$BASH_COMMAND"' ERR

# ---------------------------------------------------------------------------
# Files

# A value from an env file, without its quotes; nothing if it isn't there
env_value() {
  local file=$1 name=$2 line value
  if [[ ! -r $file ]]; then return 0; fi
  line=$(grep -E "^${name}=" "$file" | tail -n 1) || true
  value=${line#*=}
  if [[ ${#value} -ge 2 && ( $value == \'*\' || $value == \"*\" ) ]]; then
    value=${value:1:-1}
  fi
  printf '%s' "$value"
}

# Sets NAME=VALUE in an env file, keeping its other lines, its owner and its mode
set_value() {
  local file=$1 name=$2 value=$3 tmp
  tmp=$(mktemp "$(dirname "$file")/.setup.XXXXXX")
  NAME=$name VALUE=$value awk '
    index($0, ENVIRON["NAME"] "=") == 1 { print ENVIRON["NAME"] "=" ENVIRON["VALUE"]; done = 1; next }
    { print }
    END { if (!done) print ENVIRON["NAME"] "=" ENVIRON["VALUE"] }
  ' "$file" > "$tmp"
  chown --reference="$file" "$tmp"
  chmod --reference="$file" "$tmp"
  mv "$tmp" "$file"
}

# A copy of a file before it's changed, to put back if the change doesn't work.
# A file that isn't there yet is put back by removing it.
keep_copy() {
  if [[ -f $1 ]]; then cp -p "$1" "$1.before-setup-run"; else : > "$1.not-there-before-setup-run"; fi
}
put_back() {
  if [[ -f $1.before-setup-run ]]; then
    mv "$1.before-setup-run" "$1"
  elif [[ -f $1.not-there-before-setup-run ]]; then
    rm -f "$1" "$1.not-there-before-setup-run"
  fi
}
drop_copy() { rm -f "$1.before-setup-run" "$1.not-there-before-setup-run"; }

# Ends a file with a line break, if it has anything in it, before adding lines
add_line_break() {
  if [[ -s $1 && $(tail -c 1 "$1" | wc -l) -eq 0 ]]; then printf '\n' >> "$1"; fi
}

# The voice service's token in Home Assistant's secrets.yaml, without "Bearer "
ha_token() {
  local secrets=$HA_CONFIG/secrets.yaml line value
  if [[ ! -r $secrets ]]; then return 0; fi
  line=$(grep -E '^davbar_voice_service_authorization:' "$secrets" | tail -n 1) || true
  if [[ -z $line ]]; then return 0; fi
  value=${line#*:}
  value=${value#"${value%%[![:space:]]*}"}
  value=${value%"${value##*[![:space:]]}"}
  if [[ ${#value} -ge 2 && ( $value == \'*\' || $value == \"*\" ) ]]; then
    value=${value:1:-1}
  fi
  if [[ $value == "Bearer "* ]]; then
    printf '%s' "${value#Bearer }"
  else
    printf '!%s' "$value"   # never a valid token
  fi
}
valid_token() { [[ $1 =~ ^[A-Za-z0-9]{32,}$ ]]; }
new_token() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }

# A value from /etc/os-release, such as ID or VERSION_CODENAME
os_value() {
  if [[ -r $ROOT/etc/os-release ]]; then
    # shellcheck disable=SC1091
    (. "$ROOT/etc/os-release" && printf '%s' "${!1:-}")
  fi
}

docker_source_there() {
  grep -rqsF download.docker.com "$APT_DIR/sources.list" "$APT_DIR/sources.list.d"
}

# Adds Docker's package source as Docker's guide for Debian does, but checks its
# signing key's fingerprint before trusting it. Sets STOP if it can't.
add_docker_source() {
  local tmp fingerprint
  tmp=$(mktemp -d)
  if ! curl -fsSL --max-time 60 "$DOCKER_REPO/gpg" -o "$tmp/docker.asc"; then
    rm -rf "$tmp"
    blocked "Docker's signing key couldn't be downloaded, so nothing from Docker was installed"
    detail "Check the Pi can reach download.docker.com, then run this again"
    return 0
  fi
  fingerprint=$(GNUPGHOME=$tmp gpg --batch --show-keys --with-colons "$tmp/docker.asc" 2> /dev/null |
    awk -F: '$1 == "pub" { pub = 1; next } pub && $1 == "fpr" { print $10; exit }') || true
  if [[ $fingerprint != "$DOCKER_KEY_FINGERPRINT" ]]; then
    rm -rf "$tmp"
    blocked "Docker's signing key isn't the one expected, so nothing from Docker was installed"
    detail "pi/setup.sh expects the fingerprint $DOCKER_KEY_FINGERPRINT"
    return 0
  fi
  install -d -m 755 "$APT_DIR/keyrings" "$APT_DIR/sources.list.d"
  install -m 644 "$tmp/docker.asc" "$DOCKER_KEY"
  rm -rf "$tmp"
  printf 'Types: deb\nURIs: %s\nSuites: %s\nComponents: stable\nArchitectures: %s\nSigned-By: %s\n' \
    "$DOCKER_REPO" "$(os_value VERSION_CODENAME)" "$(dpkg --print-architecture)" "$(shown "$DOCKER_KEY")" \
    > "$DOCKER_SOURCE"
}

apt_get() {
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a \
    apt-get -o DPkg::Lock::Timeout=300 --quiet "$@"
}

# Waits up to $1 seconds for a command to succeed
wait_for() {
  local seconds=$1 waited=0
  shift
  until "$@"; do
    if (( waited >= seconds )); then return 1; fi
    sleep 5
    waited=$((waited + 5))
  done
}

# ---------------------------------------------------------------------------
# Docker

compose() {
  local dir=$1
  shift
  docker compose -f "$dir/compose.yaml" "$@"
}
docker_ready() {
  command -v docker > /dev/null && docker --version > /dev/null 2>&1 &&
    docker compose version > /dev/null 2>&1 && docker info > /dev/null 2>&1
}
# In a check, reports what waits for Docker; in a run, Docker should be there
need_docker() {
  if docker_ready; then return 0; fi
  if [[ $MODE == check ]]; then
    later "$1, once Docker is there"
  else
    blocked "Docker isn't running"
  fi
  return 1
}
container() { compose "$1" ps --quiet "$2" 2> /dev/null || true; }
label() { docker inspect --format "{{index .Config.Labels \"$2\"}}" "$1" 2> /dev/null || true; }
health() {
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$1" 2> /dev/null || true
}

# "current": running from this clone, with the settings its compose file gives
# now. "stale": running, but from elsewhere or with older settings. "stopped".
service_state() {
  local dir=$1 service=$2 id want have from
  id=$(container "$dir" "$service")
  if [[ -z $id ]]; then
    echo stopped
    return 0
  fi
  want=$(compose "$dir" config --hash "$service" 2> /dev/null | awk '{ print $2 }') || true
  have=$(label "$id" com.docker.compose.config-hash)
  from=$(label "$id" com.docker.compose.project.working_dir)
  if [[ $from == "$dir" && -n $want && $want == "$have" ]]; then
    echo current
  else
    echo stale
  fi
}

# Starts a service from the clone, unless it already runs from it with its
# settings now. Compose recreates only what changed, and builds an image only if
# it's missing, so this never pulls a newer one. $4 says this run changed its env
# file: then Compose is asked anyway, rather than trusting the hash to have seen it.
start_service() {
  local dir=$1 service=$2 what=$3 changed=${4:-}
  case $(service_state "$dir" "$service") in
    current)
      if [[ -z $changed ]]; then
        ok "${what^} runs from this clone"
      elif will "Restart $what, with its new settings"; then
        compose "$dir" up --detach
      fi
      ;;
    stale)
      if will "Start $what from this clone, with its settings now"; then
        compose "$dir" up --detach
      fi
      ;;
    stopped)
      if will "Start $what from this clone"; then
        compose "$dir" up --detach
      fi
      ;;
  esac
}

is_healthy() {
  local id
  id=$(container "$1" "$2")
  [[ -n $id && $(health "$id") == healthy ]]
}

# Reports a service's health; in a run, waits up to $4 minutes for it first
check_healthy() {
  local dir=$1 service=$2 what=$3 minutes=$4 id status
  id=$(container "$dir" "$service")
  if [[ -z $id ]]; then return 0; fi
  if [[ $MODE == apply ]] && ! is_healthy "$dir" "$service"; then
    note "Waiting for $what to be healthy (up to $minutes min)"
    wait_for $((minutes * 60)) is_healthy "$dir" "$service" || true
    id=$(container "$dir" "$service")
  fi
  status=$(health "$id")
  case $status in
    healthy) ok "${what^} is healthy" ;;
    starting)
      if [[ $MODE == check ]]; then
        info "${what^} is still starting"
      else
        blocked "${what^} didn't become healthy within $minutes min"
        detail "docker compose logs, in $(rel "$dir"), shows why"
      fi
      ;;
    *)
      blocked "${what^} is ${status:-not running}"
      detail "docker compose logs, in $(rel "$dir"), shows why"
      ;;
  esac
}

# ---------------------------------------------------------------------------
# The steps. Each reports what it finds; in a run, it also makes the changes.

step_pi() {
  section "The Pi"
  local tz ntp os arch pi_os='' from_docker=() from_os=() missing=()

  tz=$(timedatectl show --property=Timezone --value)
  if [[ $tz == "$TIME_ZONE" ]]; then
    ok "Time zone: $TIME_ZONE"
  elif will "Set the time zone to $TIME_ZONE (now ${tz:-unset})"; then
    timedatectl set-timezone "$TIME_ZONE"
  fi
  ntp=$(timedatectl show --property=NTP --value)
  if [[ $ntp == yes ]]; then
    ok "NTP keeps its clock right"
  elif will "Turn on NTP, to keep its clock right"; then
    timedatectl set-ntp true
  fi

  # The 64-bit Raspberry Pi OS: Debian underneath, with the file Raspberry Pi's
  # image builder (pi-gen) writes, /etc/rpi-issue, on arm64. Plain Debian has
  # the same ID, and the 32-bit Raspberry Pi OS's is raspbian.
  os=$(os_value ID)
  arch=$(dpkg --print-architecture 2> /dev/null || true)
  if [[ $os == debian && -f $ROOT/etc/rpi-issue && $arch == arm64 ]]; then
    pi_os=1
    ok "The 64-bit Raspberry Pi OS"
  else
    info "Not the 64-bit Raspberry Pi OS, so this installs no packages here"
  fi

  if snap list docker > /dev/null 2>&1; then
    blocked "Docker is installed as a snap, which can't reach /opt"
    detail "Remove it (sudo snap remove docker), then run this again, which installs Docker's own"
    return 0
  fi
  if ! command -v docker > /dev/null || ! docker --version > /dev/null 2>&1; then
    from_docker+=(docker-ce docker-ce-cli containerd.io)
  fi
  if ! docker compose version > /dev/null 2>&1; then from_docker+=(docker-compose-plugin); fi
  if ! docker buildx version > /dev/null 2>&1; then from_docker+=(docker-buildx-plugin); fi
  if ! systemctl cat avahi-daemon.service > /dev/null 2>&1; then from_os+=(avahi-daemon); fi
  # This script's own checks use them; both come with Raspberry Pi OS
  if ! command -v python3 > /dev/null; then from_os+=(python3); fi
  if ! command -v curl > /dev/null; then from_os+=(curl); fi
  # For checking Docker's signing key
  if (( ${#from_docker[@]} )) && ! docker_source_there && ! command -v gpg > /dev/null; then
    from_os+=(gpg)
  fi
  missing=("${from_docker[@]}" "${from_os[@]}")
  if (( ${#missing[@]} )); then
    if [[ -z $pi_os ]]; then
      if [[ $os == raspbian ]]; then
        blocked "This is the 32-bit Raspberry Pi OS, which Docker's own packages stopped at v28"
        detail "Put the 64-bit Raspberry Pi OS on the SD card, then run this again"
      else
        blocked "Missing: ${missing[*]}"
        detail "This script installs packages only on the 64-bit Raspberry Pi OS: install them, then run it again"
      fi
      return 0
    fi
    # Only these and what they need, without their recommended extras
    if (( ${#from_os[@]} )) && will "Install ${from_os[*]}, from Raspberry Pi OS"; then
      apt_get update
      apt_get install --yes --no-install-recommends "${from_os[@]}"
    fi
    if (( ${#from_docker[@]} )); then
      if ! docker_source_there && will "Add Docker's package source ($DOCKER_REPO), checking its signing key"; then
        add_docker_source
        if [[ -n $STOP ]]; then return 0; fi
      fi
      if will "Install ${from_docker[*]}, from Docker"; then
        apt_get update
        apt_get install --yes --no-install-recommends "${from_docker[@]}"
      fi
    fi
  fi

  if [[ $MODE == check && " ${from_docker[*]} " == *" docker-ce "* ]]; then
    :   # installing it starts it
  elif systemctl is-active --quiet docker; then
    if docker_ready; then
      ok "Docker $(docker version --format '{{.Server.Version}}'), with Compose $(docker compose version --short)"
    fi
  elif will "Start Docker"; then
    systemctl enable --now docker
  fi
  if [[ $MODE == check && " ${from_os[*]} " == *" avahi-daemon "* ]]; then
    :
  elif systemctl is-active --quiet avahi-daemon; then
    ok "Avahi, for the taps' .local names"
  elif will "Start Avahi, for the taps' .local names"; then
    systemctl enable --now avahi-daemon
  fi

  if [[ " $(id -nG "$PI_USER") " == *" docker "* ]]; then
    ok "$PI_USER is in the docker group"
  elif will "Add $PI_USER to the docker group (from their next login)"; then
    usermod -aG docker "$PI_USER"
  fi
}

step_voice() {
  section "The voice service"
  local env_token ha written=''

  env_token=$(env_value "$VOICE_ENV" VOICE_SERVICE_TOKEN)
  ha=$(ha_token)
  if [[ -n $ha ]] && ! valid_token "$ha"; then
    blocked "Home Assistant's secrets.yaml has a davbar_voice_service_authorization that isn't \"Bearer <token>\", with 32 or more letters and digits"
    return 0
  fi
  if [[ -n $env_token ]] && ! valid_token "$env_token"; then
    blocked "voice-service.env's VOICE_SERVICE_TOKEN isn't 32 or more letters and digits"
    detail "Empty it, and this makes a new one"
    return 0
  fi
  if [[ -n $env_token ]] && [[ -z $ha || $env_token == "$ha" ]]; then
    ok "voice-service.env has its token"
  elif [[ -n $ha && -z $env_token ]]; then
    if will "Give voice-service.env Home Assistant's token"; then
      write_voice_env "$ha"
      written=1
    fi
  elif [[ -n $ha ]]; then
    if will "Give voice-service.env Home Assistant's token, which differs from its own (as after restoring Home Assistant from a backup)"; then
      write_voice_env "$ha"
      written=1
    fi
  elif will "Give voice-service.env a new token"; then
    write_voice_env "$(new_token)"
    written=1
  fi
  if [[ -f $VOICE_ENV ]]; then
    if [[ $(stat -c '%a %U' "$VOICE_ENV") == "600 $PI_USER" ]]; then
      ok "Only $PI_USER can read voice-service.env"
    elif will "Make voice-service.env readable only by $PI_USER"; then
      chown "$PI_USER:" "$VOICE_ENV"
      chmod 600 "$VOICE_ENV"
    fi
  fi

  if ! need_docker "Start the voice service from this clone"; then return 0; fi
  start_service "$VOICE_DIR" voice-service "the voice service" "$written"
  check_healthy "$VOICE_DIR" voice-service "the voice service" 2
}

# Writes the voice service's token, starting from the example if there's no file
write_voice_env() {
  if [[ ! -f $VOICE_ENV ]]; then
    install -m 600 "$VOICE_DIR/voice-service.env.example" "$VOICE_ENV"
    chown "$PI_USER:" "$VOICE_ENV"
  fi
  set_value "$VOICE_ENV" VOICE_SERVICE_TOKEN "$1"
}

step_ha() {
  section "Home Assistant"
  local conf=$HA_CONFIG/configuration.yaml secrets=$HA_CONFIG/secrets.yaml
  local folder aside token changed='' id

  if [[ -d $HA_CONFIG ]]; then
    ok "Its own configuration: $(shown "$HA_CONFIG")"
  elif will "Make $(shown "$HA_CONFIG"), for its own configuration"; then
    mkdir -p "$HA_CONFIG"
  fi
  # The mounts sit on empty folders. Ones with files in them, as in a copied
  # configuration, would be hidden by the mounts.
  for folder in custom_sentences packages; do
    if [[ -d $HA_CONFIG/$folder && -n $(ls -A "$HA_CONFIG/$folder") ]]; then
      aside=$HA_CONFIG/$folder.before-setup
      if [[ -e $aside ]]; then aside+=.$(date +%Y%m%d%H%M%S); fi
      if will "Move its own $folder folder aside, to $(basename "$aside"), as the clone's is mounted over it"; then
        mv "$HA_CONFIG/$folder" "$aside"
      fi
    fi
  done

  if ! need_docker "Start Home Assistant from this clone"; then return 0; fi
  start_service "$HA_DIR" homeassistant "Home Assistant"

  # A new Home Assistant makes its configuration as it starts
  if [[ $MODE == apply && ! -f $conf ]]; then
    note "Waiting for Home Assistant to make its configuration (up to 5 min)"
    if ! wait_for 300 test -f "$conf"; then
      blocked "Home Assistant didn't make configuration.yaml within 5 min"
      detail "docker compose logs, in pi/home-assistant, shows why"
      return 0
    fi
  fi
  if [[ ! -f $conf ]]; then
    later "Add DavBar's packages to configuration.yaml, once Home Assistant has made it"
  elif grep -Eq '^[[:space:]]+packages:[[:space:]]*!include_dir_named[[:space:]]+packages[[:space:]]*(#.*)?$' "$conf"; then
    ok "configuration.yaml loads DavBar's actions (packages)"
  elif grep -Eq '^homeassistant:' "$conf"; then
    blocked "configuration.yaml has its own homeassistant: section, so DavBar's packages line goes in it by hand"
    detail "Under homeassistant:, add    packages: !include_dir_named packages    then run this again"
    return 0
  elif will "Add DavBar's packages to configuration.yaml"; then
    keep_copy "$conf"
    add_line_break "$conf"
    printf '\n# The actions for DavBar, mounted from its repo (pi/README.md)\nhomeassistant:\n  packages: !include_dir_named packages\n' >> "$conf"
    changed=1
  fi

  token=$(env_value "$VOICE_ENV" VOICE_SERVICE_TOKEN)
  if [[ -n $(ha_token) ]]; then
    ok "secrets.yaml has the voice service's token"
  elif [[ ! -f $conf ]]; then
    later "Add the voice service's token to secrets.yaml, once Home Assistant has made it"
  elif [[ -z $token ]]; then
    later "Add the voice service's token to secrets.yaml"
  elif will "Add the voice service's token to secrets.yaml"; then
    keep_copy "$secrets"
    if [[ -f $secrets ]]; then add_line_break "$secrets"; fi
    printf 'davbar_voice_service_authorization: "Bearer %s"\n' "$token" >> "$secrets"
    changed=1
  fi

  if [[ -n $changed ]]; then
    note "Checking Home Assistant's configuration"
    if ! ha_config_ok; then
      put_back "$conf"
      put_back "$secrets"
      blocked "Home Assistant's configuration check found a problem, so these changes were undone, and it wasn't restarted"
      detail "Developer tools > YAML > Check configuration shows what"
      return 0
    fi
    drop_copy "$conf"
    drop_copy "$secrets"
    if will "Restart Home Assistant, to load them"; then
      compose "$HA_DIR" restart homeassistant
    fi
  fi

  if [[ -z $(container "$HA_DIR" homeassistant) ]]; then return 0; fi
  if [[ $MODE == apply ]] && ! ha_answers; then
    note "Waiting for Home Assistant to answer (up to 5 min)"
    wait_for 300 ha_answers || true
  fi
  if ha_answers; then
    ok "It answers on port 8123"
  elif [[ $MODE == check ]]; then
    info "It doesn't answer on port 8123 yet: it may still be starting"
  else
    blocked "Home Assistant doesn't answer on port 8123"
    detail "docker compose logs, in pi/home-assistant, shows why"
    return 0
  fi
  # Only from the clone does it have the mounts
  if [[ $(service_state "$HA_DIR" homeassistant) != current ]]; then return 0; fi
  id=$(container "$HA_DIR" homeassistant)
  if docker exec "$id" test -f /config/custom_sentences/en/davbar.yaml &&
    docker exec "$id" test -f /config/packages/davbar.yaml; then
    ok "It sees DavBar's sentences and actions in this clone"
  else
    problem "It can't see DavBar's sentences and actions in this clone (its mounts)"
  fi
}

# Home Assistant's own configuration check, in a throwaway container. Its output
# isn't shown: it can include values from secrets.yaml.
ha_config_ok() {
  local out
  out=$(compose "$HA_DIR" run --rm -T --entrypoint python3 homeassistant \
    -m homeassistant --script check_config --config /config 2>&1) || return 1
  ! grep -q 'Failed config' <<< "$out"
}
ha_answers() {
  [[ $(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 5 http://127.0.0.1:8123/ || true) == 200 ]]
}

step_whisper() {
  section "Whisper"
  if ! need_docker "Start Whisper from this clone"; then return 0; fi
  start_service "$WHISPER_DIR" whisper "Whisper"
  # Its first start downloads its model
  check_healthy "$WHISPER_DIR" whisper "Whisper" 15
}

step_caddy() {
  section "Caddy"
  local dir hash home tap value report line written='' taps=() wrong=()

  for dir in data config; do
    if [[ ! -d $CADDY_OPT/$dir ]] && will "Make $(shown "$CADDY_OPT/$dir"), for its certificates"; then
      mkdir -p "$CADDY_OPT/$dir"
    fi
  done
  if [[ ! -f $CADDY_ENV ]]; then
    if will "Make $(shown "$CADDY_ENV") from caddy.env.example, readable only by root"; then
      mkdir -p "$CADDY_OPT"
      install -m 600 "$CADDY_DIR/caddy.env.example" "$CADDY_ENV"
    else
      detail "Then it says which values to fill in"
      return 0
    fi
  elif [[ $(stat -c %a "$CADDY_ENV") != 600 ]]; then
    if will "Make $(shown "$CADDY_ENV") readable only by root"; then chmod 600 "$CADDY_ENV"; fi
  fi

  # Each value's form, without showing it
  check_value() {
    local value
    value=$(env_value "$CADDY_ENV" "$1")
    if [[ -z $value ]]; then
      wrong+=("$1 is empty: it's $3")
    elif [[ ! $value =~ $2 ]]; then
      wrong+=("$1 doesn't look like $3")
    fi
  }
  check_value DUCKDNS_API_TOKEN '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' \
    "DuckDNS's token, from duckdns.org once logged in"
  check_value DAVBAR_HOME_NAME '^[A-Za-z0-9-]+\.duckdns\.org$' "the home's DuckDNS name, ending .duckdns.org"
  for tap in 1 2 3; do
    check_value "DAVBAR_TAP${tap}_ADDRESS" '^[0-9]{1,3}(\.[0-9]{1,3}){3}(:[0-9]{1,5})?$' \
      "tap $tap's address on the home network, such as 192.168.1.10, with :port if it isn't 80"
  done
  check_value DAVBAR_TAPS_LOGIN '^[^[:space:]]+$' "the user name the taps' ports ask for, with no spaces"
  hash=$(env_value "$CADDY_ENV" DAVBAR_TAPS_PASSWORD_HASH)
  if [[ -n $hash && ! $hash =~ $BCRYPT ]]; then
    wrong+=("DAVBAR_TAPS_PASSWORD_HASH doesn't look like a bcrypt hash: empty it, and this asks for the password")
  fi
  if (( ${#wrong[@]} )); then
    blocked "$(shown "$CADDY_ENV") needs filling in:"
    for line in "${wrong[@]}"; do detail "- $line"; done
    detail "sudoedit $(shown "$CADDY_ENV"), then run this again. Leave DAVBAR_TAPS_PASSWORD_HASH empty, and this asks for the taps' password and makes it."
    return 0
  fi
  if [[ -n $hash ]]; then
    ok "$(shown "$CADDY_ENV") has all its values"
  fi

  if ! need_docker "Build Caddy and start it from this clone"; then return 0; fi
  if ! docker image inspect "$CADDY_IMAGE" > /dev/null 2>&1; then
    if will "Build Caddy's image, with its DuckDNS plugin (a few minutes)"; then
      compose "$CADDY_DIR" build
    else
      if [[ -z $hash ]]; then later "Ask for the taps' password, and write its hash to $(shown "$CADDY_ENV")"; fi
      later "Start Caddy from this clone"
      return 0
    fi
  fi
  if [[ -z $hash ]]; then
    if will "Ask for the taps' password, and write its hash to $(shown "$CADDY_ENV")"; then
      ask_password_hash
      if [[ -n $STOP ]]; then return 0; fi
      written=1
    else
      later "Start Caddy from this clone"
      return 0
    fi
  fi

  # What Caddy makes of the Caddyfile with these values, compared, not shown
  home=$(env_value "$CADDY_ENV" DAVBAR_HOME_NAME)
  for tap in 1 2 3; do
    value=$(env_value "$CADDY_ENV" "DAVBAR_TAP${tap}_ADDRESS")
    if [[ $value != *:* ]]; then value+=:80; fi
    taps+=("$value")
  done
  report=$(compose "$CADDY_DIR" run --rm -T caddy caddy adapt --config /etc/caddy/Caddyfile 2> /dev/null |
    EXPECT_HOME=$home EXPECT_TAPS="${taps[*]}" python3 -c "$CHECK_SITES") || true
  if [[ $report == ok ]]; then
    ok "Its 4 sites are on the home's name and lead where .env says, and the taps' 3 check the login and keep it from the taps"
  else
    blocked "Its sites aren't as expected, so it wasn't started:"
    while IFS= read -r line; do detail "- $line"; done <<< "$report"
    return 0
  fi

  start_service "$CADDY_DIR" caddy "Caddy" "$written"
  if [[ -z $(container "$CADDY_DIR" caddy) ]]; then return 0; fi
  if [[ $MODE == apply && $(port_codes "$home") != "$WANT_CODES" ]]; then
    note "Waiting for its sites to answer (up to 3 min, as a new Pi asks for its certificates)"
    wait_for 180 ports_answer "$home" || true
  fi
  report=$(port_codes "$home")
  if [[ $report == "$WANT_CODES" ]]; then
    ok "2723 answers 200 (Home Assistant), and 2724 to 2726 answer 401 without the login"
  else
    blocked "Its ports answer ${report//:/ → }, not ${WANT_CODES//:/ → }"
    detail "docker compose logs, in pi/caddy, shows why"
  fi
}

ask_password_hash() {
  local password='' again='' hash
  read -r -s -p "    The taps' password: " password || true
  if [[ -t 0 ]]; then printf '\n'; fi
  read -r -s -p "    Again: " again || true
  if [[ -t 0 ]]; then printf '\n'; fi
  if [[ -z $password ]]; then
    blocked "No password was given, so no hash was written"
    return 0
  fi
  if [[ $password != "$again" ]]; then
    blocked "The two passwords differ, so no hash was written"
    return 0
  fi
  hash=$(printf '%s\n' "$password" |
    compose "$CADDY_DIR" run --rm -T caddy caddy hash-password 2> /dev/null | tail -n 1) || true
  if [[ ! $hash =~ $BCRYPT ]]; then
    blocked "Caddy didn't make a hash of the password"
    return 0
  fi
  set_value "$CADDY_ENV" DAVBAR_TAPS_PASSWORD_HASH "'$hash'"
}

# Each port's status code, from the Pi itself, with no login
port_codes() {
  local home=$1 port code codes=()
  for port in 2723 2724 2725 2726; do
    code=$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 10 \
      --resolve "$home:$port:127.0.0.1" "https://$home:$port/" || true)
    codes+=("$port:${code:-000}")
  done
  printf '%s' "${codes[*]}"
}
# shellcheck disable=SC2329  # called by wait_for
ports_answer() { [[ $(port_codes "$1") == "$WANT_CODES" ]]; }

# What only you can do, as far as Home Assistant's own files tell
step_left() {
  section "Left for you"
  local key value owner=no tz=- wyoming=no pipeline=no duckdns=no found=()

  if [[ -d $HA_CONFIG/.storage ]]; then
    while read -r key value; do
      case $key in
        owner) owner=$value ;;
        time_zone) tz=$value ;;
        wyoming) wyoming=$value ;;
        pipeline) pipeline=$value ;;
        duckdns) duckdns=$value ;;
      esac
    done < <(python3 -c "$READ_HA_STATE" "$HA_CONFIG" || true)
  fi
  if [[ $owner == yes ]]; then
    ok "Home Assistant has its owner account"
    if [[ $tz == "$TIME_ZONE" ]]; then
      ok "Its time zone: $TIME_ZONE"
    else
      left "Set Home Assistant's time zone to $TIME_ZONE: Settings > System > Home information"
    fi
  else
    left "Make Home Assistant's owner account, with the time zone $TIME_ZONE: http://$(hostname).local:8123"
  fi
  if [[ $wyoming == yes ]]; then
    ok "Its Wyoming integration, for Whisper"
  else
    left "Add the Wyoming Protocol integration, host 127.0.0.1 and port 10300 (docs/voice-service.md#whisper)"
  fi
  if [[ $pipeline == yes ]]; then
    ok "Its preferred Assist pipeline has speech-to-text"
  else
    left "Give the preferred Assist pipeline faster-whisper for speech-to-text (docs/voice-service.md#the-assist-pipeline)"
  fi
  info "The router forwards ports 2723 to 2726 to this Pi (which this can't check)"

  if [[ $duckdns == yes ]]; then found+=("Home Assistant's DuckDNS integration"); fi
  if grep -rqsi duckdns "$ROOT/etc/crontab" "$ROOT/etc/cron.d" "$ROOT/var/spool/cron/crontabs"; then
    found+=("a cron job")
  fi
  if systemctl list-timers --all --no-legend 2> /dev/null | grep -qi duck; then found+=("a systemd timer"); fi
  if (( ${#found[@]} )); then
    info "The DuckDNS name is kept pointing at the home by: ${found[*]}"
  else
    info "Nothing on this Pi updates the DuckDNS name, so the router probably does"
  fi
}

# ---------------------------------------------------------------------------
# Python for reading JSON: Caddy's adapted configuration, and Home Assistant's own
# files. Both print only results, never values.

read -r -d '' CHECK_SITES << 'PY' || true
import json, os, sys

try:
    config = json.load(sys.stdin)
except ValueError:
    print("Caddy couldn't read the Caddyfile with these values")
    sys.exit(1)
hosts, dials, logins, kept_from_taps = [], [], 0, 0

def walk(node):
    global logins, kept_from_taps
    if isinstance(node, dict):
        if node.get("handler") == "authentication":
            logins += 1
        if node.get("handler") == "reverse_proxy":
            dials.extend(u.get("dial", "") for u in node.get("upstreams", []))
            deleted = node.get("headers", {}).get("request", {}).get("delete", [])
            if "Authorization" in deleted:
                kept_from_taps += 1
        for match in node.get("match", []) or []:
            if isinstance(match, dict):
                hosts.extend(h.lower() for h in match.get("host", []))
        for value in node.values():
            walk(value)
    elif isinstance(node, list):
        for value in node:
            walk(value)

walk(config)
home = os.environ["EXPECT_HOME"].lower()
taps = os.environ["EXPECT_TAPS"].split()
problems = []
if hosts != [home] * 4:
    problems.append("its sites aren't the 4 on the home's name (%d found)" % len(hosts))
if sorted(dials) != sorted(["127.0.0.1:8123"] + taps):
    problems.append("its sites don't lead to Home Assistant and the 3 taps' addresses in .env")
if logins != 3:
    problems.append("%d sites check the login, not 3" % logins)
if kept_from_taps != 3:
    problems.append("%d sites keep the login from the tap, not 3" % kept_from_taps)
print("\n".join(problems) or "ok")
sys.exit(1 if problems else 0)
PY

read -r -d '' READ_HA_STATE << 'PY' || true
import json, os, sys

storage = os.path.join(sys.argv[1], ".storage")

def data(name):
    try:
        with open(os.path.join(storage, name)) as f:
            return json.load(f).get("data") or {}
    except (OSError, ValueError, AttributeError):
        return {}

domains = {e.get("domain") for e in data("core.config_entries").get("entries", [])}
pipelines = data("assist_pipeline.pipelines")
preferred = [p for p in pipelines.get("items", []) if p.get("id") == pipelines.get("preferred_item")]
print("owner", "yes" if "user" in data("onboarding").get("done", []) else "no")
print("time_zone", data("core.config").get("time_zone") or "-")
print("wyoming", "yes" if "wyoming" in domains else "no")
print("duckdns", "yes" if "duckdns" in domains else "no")
print("pipeline", "yes" if preferred and preferred[0].get("stt_engine") else "no")
PY

# ---------------------------------------------------------------------------

# In a run, a step that's blocked stops the rest, which need it. A check goes on,
# to report everything.
run_steps() {
  STOP=''
  step_pi
  if ! go_on; then return 0; fi
  step_voice
  if ! go_on; then return 0; fi
  step_ha
  if ! go_on; then return 0; fi
  step_whisper
  if ! go_on; then return 0; fi
  step_caddy
}
go_on() {
  if [[ -n $STOP && $MODE == apply ]]; then return 1; fi
  STOP=''
}

report() {
  MODE=check TODO=0 PROBLEMS=0 LEFT=0
  run_steps
  step_left
  printf '\n'
  if (( TODO == 0 && PROBLEMS == 0 && LEFT == 0 )); then
    echo "Everything is set up."
  elif (( TODO == 0 && PROBLEMS == 0 )); then
    echo "This script's part is done. The steps marked ☐ are yours."
  else
    echo "To change (→): $TODO. To fix (✗): $PROBLEMS. Yours (☐): $LEFT."
  fi
}

finish() {
  if (( TODO == 0 && PROBLEMS == 0 )); then exit 0; fi
  exit 1
}

usage() {
  sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

main() {
  local check_only='' yes='' arg answer=''

  for arg in "$@"; do
    case $arg in
      --check) check_only=1 ;;
      --yes) yes=1 ;;
      -h | --help) usage; exit 0 ;;
      *) usage >&2; exit 2 ;;
    esac
  done
  if [[ $(id -u) != 0 ]]; then
    echo "Run it with sudo: sudo $0${check_only:+ --check}" >&2
    exit 2
  fi
  PI_USER=${SUDO_USER:-}
  if [[ -z $PI_USER || $PI_USER == root ]]; then
    echo "Run it with sudo from your own user, not as root: it sets up the Pi for whoever runs it" >&2
    exit 2
  fi
  if [[ $(stat -c %U "$CLONE") != "$PI_USER" ]]; then
    echo "This clone ($CLONE) isn't $PI_USER's: run it as the user who cloned it" >&2
    exit 2
  fi

  printf "DavBar's Pi, set up from %s\n" "$CLONE"
  if [[ -n $check_only ]]; then printf '(Checking only: nothing is changed.)\n'; fi
  report
  if [[ -n $check_only ]]; then finish; fi
  if (( TODO == 0 )); then
    if (( PROBLEMS )); then
      printf '\nNothing to change until the problems marked ✗ are fixed.\n'
      exit 1
    fi
    printf '\nNothing to change.\n'
    exit 0
  fi
  if [[ -z $yes ]]; then
    printf '\n'
    read -r -p "Make the changes marked →? [y/N] " answer || true
    if [[ $answer != [Yy]* ]]; then
      echo "Nothing was changed."
      exit 1
    fi
  fi

  printf '\nMaking the changes\n'
  MODE=apply PROBLEMS=0 TODO=0
  run_steps
  printf '\n=== Now ===\n'
  report
  finish
}

main "$@"
