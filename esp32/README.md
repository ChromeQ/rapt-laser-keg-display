# DavBar Keg Display Firmware

This PlatformIO project contains the Arduino firmware for a Seeed Studio XIAO ESP32-S3 connected to a 4-inch Spectra 6 e-paper display.

The device is powered over USB and always on. At startup, the firmware mounts its
two filesystems and joins the saved Wi-Fi network. Once connected, it advertises
`<hostname>-<deviceId>.local` over mDNS and serves the web app.

With no saved network, it starts a setup access point. With a saved network, it
retries every 30 seconds and never gives up. After 5 minutes without Wi-Fi it also
opens the setup access point, so the network can be changed, and closes it once
Wi-Fi connects. Retries pause while a phone is connected to the access point,
because searching for the router disturbs it.

The screen shows the stored picture with the keg strip below it, drawn from the
chosen laser's readings, or setup help while there's no picture. The firmware
redraws only when something shown changes, and at startup only if the screen would
differ from the one it last drew; a forced refresh from the web app redraws it
anyway. [The display](../docs/display.md) describes the screen, the strip, the redraw
rules and each tap's fit to its case.

## Building and uploading

The normal build and upload workflow runs from `../app`:

```bash
pnpm device:build --config config/tap-1.json
pnpm device:upload --config config/tap-1.json
pnpm device:upload --config config/tap-1.json --ota
```

These commands build the web filesystem and firmware with the same shared device
profile. See the [project README](../README.md) for profile fields and all commands.

Raw PlatformIO commands are intended for firmware-only development. From the
repository root, set `DEVICE_CONFIG` to choose the tap. Without it, raw builds
(including the IDE's) use `config/example.json`, so they compile but shouldn't be
uploaded:

```bash
DEVICE_CONFIG=config/tap-1.json ~/.platformio/penv/bin/platformio run -d esp32
DEVICE_CONFIG=config/tap-1.json ~/.platformio/penv/bin/platformio run -d esp32 --target upload
```

Profile paths are resolved relative to the repository root. A raw firmware upload
does not rebuild or upload the LittleFS web filesystem. Every build needs
`config/secrets.json` (see the project README).

## Storage

`partitions.csv` splits the 8 MB flash:

| Partition | Size | Holds |
| --- | --- | --- |
| `nvs` | 20 KB | Settings, such as the saved Wi-Fi network |
| `app0`, `app1` | 1.75 MB each | Two firmware slots, for over-the-air updates |
| `spiffs` | 512 KB | The web app (two gzipped pages), replaced by every filesystem upload |
| `store` | 3.9 MB | The screen image (and how the web app drew it), the device log and the beer library |
| `coredump` | 64 KB | Crash dumps |

Filesystem and firmware uploads never touch `nvs` or `store`. `store` has a custom
subtype because PlatformIO uploads the filesystem to the last `spiffs`, `fat` or
`littlefs` partition it finds.

Changing the partition table needs one full erase, which also clears the saved
Wi-Fi and image. From the repository root:

```bash
~/.platformio/penv/bin/platformio run -d esp32 --target erase
```

Then upload everything again over USB from `../app` with `pnpm device:upload`.

## Lasers

`LaserScanner` listens for RAPT Laser Level Sensor broadcasts with NimBLE, decoded by
`lib/RaptLaser`, which also turns a distance into litres. It scans actively: a
laser's advertisement holds only its service UUID, and the reading comes in the scan
response, which it sends only when asked (see
[the sensor](../docs/rapt-laser-sensor.md)). The radio is shared with Wi-Fi, so scanning
listens for 50ms of every 100ms, and pauses while Wi-Fi connects and during
over-the-air updates.

Each tap shows one laser, chosen in the web app or on the setup page (`POST /laser`
with `address` and `mode`, `smart` or `eco`; an empty `address` clears it) and kept
in settings until a factory reset. Until one is
chosen, the tap asks every laser for readings. After that it asks only the chosen
one, using the Bluetooth controller's accept list, so each laser answers one tap.
`GET /lasers` lists every laser in `config/lasers.json`, heard or not, plus any
other RAPT laser heard, and asks every laser for the next minute, so the picker
shows them all while it's open.

The device log records a `laser reading` entry when a reading changes (at most one
every 10 seconds per laser, unless the mode changes) and a `lasers heard` summary
every 5 minutes. The summary gives each laser's broadcast count, signal range and
longest gap, the broadcasts heard from any device (none at all means Bluetooth is
getting no time on the radio; once a laser is chosen, only its broadcasts count)
and the free memory. Once a laser is chosen, the
others only appear when a search heard them. The Status dialog shows each laser's
latest reading.

## Beer library

`LibraryManager` keeps up to 30 beers in `/library` on `store`, so uploads and
firmware updates keep them: each beer's 400 x 400 picture (a JPEG of at most 70 KB)
and thumbnail (at most 16 KB), named by the picture's CRC-32, and one index file with
when each was last shown and its name, if it has one (`<id> <seconds>[ <name>]` a
line). A name is at most 40 characters (not bytes), UTF-8 on one line, with spaces
trimmed and run together; one saved with a beer fills in a missing name but never
replaces one, and `POST /library/name` renames. A beer's lines of text, if it has
any, are in `<id>.lines`: the JSON the web app or the voice service sent, kept unread
(at most 4 KB, UTF-8 on one line, and strictly a JSON array, so a good copy is never
replaced by one nothing can read; what's in it isn't looked at). A save with a `lines`
part replaces them, `[]` taking them away; one without keeps them, so a page from
before lines can't wipe them. Removing a beer removes its lines. The web app does all the image work;
the tap only stores, lists, names and removes them. LittleFS is slow with many files in a folder, so the tap keeps
the list in memory and reads only file names at boot. The web server restarts the
tap if one request holds it for 5s, which is why a removal takes at most 10 beers
(about 2s). One upload at a time; a cut-off upload is cleaned up, and boot removes
any leftover files. The rules are in `lib/BeerLibrary`, with laptop tests.

Other taps' pages can read, rename and remove a tap's beers. CORS answers only http pages at
`.local` names, localhost and private addresses, and, through the home's proxy (see
[the web app](../docs/web-app.md#away-from-home)), https pages at the name the request
came to and at one of the taps' `remotePort`s, which send the proxy's login with
their requests.

## Routes

| Route | Does |
| --- | --- |
| `GET /` | The web app, or the setup page while the setup access point is open |
| `GET /scan`, `POST /connect`, `GET /connect` | The setup page's Wi-Fi networks, saving one, and how joining it went |
| `GET /status` | The device, Wi-Fi, screen image (with `image.source`), lasers, strip, library and memory |
| `GET /image`, `POST /image` | The stored picture; uploading one, 80,000 bytes (the square) or 120,000 (the whole screen), optionally with `laser`, `mode` and `source` |
| `POST /refresh`, `POST /reboot`, `POST /factory-reset` | The settings menu's actions |
| `GET /log` | The device log as one CSV file |
| `GET /lasers`, `POST /laser` | Every laser heard, and choosing this tap's laser (`address`, or `none`) and `mode` (`smart` or `eco`) |
| `GET /strip`, `POST /strip/test`, `POST /strip/live` | The strip's values and laser, and the test values (see [the display](../docs/display.md#test-values)) |
| `GET /setup-help?screen=join\|ready` | The setup help drawing, for the web app's preview |
| `GET /library`, `GET /library/<id>.jpg`, `GET /library/<id>.thumb.jpg` | The beers, last shown first, with their names (`null` for none) and whether they have lines, and their files |
| `GET /library/<id>.lines` | A beer's lines of text, as JSON, never cached; 404 when it has none |
| `POST /library`, `POST /library/remove` | Saving a beer (`image.jpg` and `thumbnail.jpg`, and `name` and `lines` if it has them; 400 for lines that break the rules, 409 when full), and removing up to 10 (`ids`) |
| `POST /library/name` | Naming a beer (`id` and `name`; an empty `name` takes it away): 400 for a name that breaks the rules, 404 for a beer the tap doesn't have |

## Unit tests

Code without Arduino dependencies is tested on the laptop by the `native`
environment: the laser decoder and the litres (`test_rapt_laser`, with the same
captures and keg levels as the TypeScript decoder's tests in `app/rapt-laser`), the
strip's drawing and redraw rules (`test_strip`, `test_strip_tracker`), where a picture
goes on the screen and each tap's fit (`test_screen_layout`), the setup help
(`test_setup_help`), the beer library's rules (`test_beer_library`), the crash
details entry (`test_crash_report`) and writing a file that must reach the flash
(`test_data_file`). From the
repository root:

```bash
~/.platformio/penv/bin/platformio test -d esp32 -e native
```

## Device log

`DeviceLog` records events to the serial port and to numbered CSV segments in
`/log` on `store`: 16 segments of up to 64 KB, the oldest removed first. Entries
are held in memory and written every 5 minutes, or sooner when 4 KB build up or
before a restart. Rare entries are written straight away, with anything held
before them, so a power cut soon after doesn't lose them (`logEventNow`): a boot,
Wi-Fi saved, a laser chosen, a picture uploaded, a redraw, a beer saved or removed. Each entry has a UTC time, the uptime in seconds, the event and
its details. Until the internet time arrives, marked by a `clock synced` entry, the
time is empty after a power cut, or carried over and slightly off after a restart. The boot entry includes the reset reason and the firmware build
ID (the start of the ELF SHA-256), which tells builds apart.

After a crash, ESP-IDF saves a crash dump to the `coredump` partition before the
tap restarts. At the next start, right after the boot entry, the tap logs a `crash
details` entry from it, and removes the dump only once that entry is written to
the log file, so each crash is logged once:

```text
task loopTask, firmware 4a963c9d, read from a bad address 0x00000000 (exception 28), backtrace 0x4200d1a2 0x4200e3f4
```

That is the task that crashed (`loopTask` is the Arduino loop, `async_tcp` the web
server), the build that crashed, Xtensa's exception cause (with the address for
the causes that have one) and up to 16 addresses: where it crashed, then the
calls that led there, `(cut short)` if the stack couldn't be followed further.
abort(), such as a failed check, stops the firmware by writing to address 0, so it
shows as `wrote to a bad address 0x00000000 (exception 29)` with `panic_abort` and
`abort` first in the backtrace: the calls after them show why. After a watchdog
the cause can be left over from before; the backtrace still shows where. `pnpm
device:crash` turns the addresses into code (README, Reading a crash).

While there is a dump, a `/crash.progress` file on `store` keeps how far the tap
got with it, naming the dump by its size and checksum, so a restart carries on
and a file left from an earlier dump never applies to a new one. At a start
without a dump the tap only reads the dump's size, and removes a progress file
left behind. Each step can fail without losing the crash:

- The tap writes "reading" before it reads the dump. If it finds that at the
  next start, reading stopped the tap (a crash or a power cut), so it logs `crash
  details` as unreadable and removes the dump without reading it: one extra
  restart at most. That holds whichever dump is there then, as a crash while
  reading saves its own dump over the one it was reading.
- A read that returns an error (a damaged dump, or a flash read that failed) is
  tried again at the next start; at the third start the tap logs the error and
  removes the dump.
- If the entry can't be written, the dump stays and is read again at the next
  start. The entry and the progress file count as written only once they are on
  the flash: written with checked POSIX calls, flushed and closed without an error
  (`lib/DataFile`, tested in `test_data_file`), as Arduino's `File::print` reports
  a full store as written. The whole log is written that way.
- If removing the dump fails, the progress file says it is logged, so a later
  start removes it without logging it twice.

The steps and the entry's text are in `lib/CrashReport`, tested in
`test_crash_report` with each step failing; `src/DeviceLog.cpp` does each step on
the tap.

`GET /log` streams the whole log as one CSV file.

## Over-the-air updates

Once the device has joined Wi-Fi, `ArduinoOTA` accepts firmware and filesystem
uploads at `<hostname>-<deviceId>.local`, checked against the hash of
`otaPassword`. Filesystem uploads always go to the `spiffs` partition. The device
log records each update starting, finishing or failing, and the next boot entry
shows the new firmware ID. Setting `DEVICE_OTA=1` makes `scripts/device_config.py`
switch PlatformIO's upload to `espota`, which is what `--ota` does.
