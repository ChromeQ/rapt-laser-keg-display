# The public repo plan

Done 2026-12-13: public as `ChromeQ/rapt-laser-keg-display`, one commit (`2eb4450`)
with the same tree as the old repo's `master`. The laptop and the Pi work from it, and
the old repo is archived. This plan isn't edited again: anything in "Not in this
work" gets its own plan when picked up.

## Goal

Share the whole project as a public repo, `ChromeQ/rapt-laser-keg-display`, for
people building something like it around the RAPT Laser Level Sensor. That means the
firmware and its screen driver, the web app, the sensor's decoder, the voice service
and the Pi's files. Today's files go in as one initial commit, with no history, once
checks show that nothing in them is private. From then on, the public repo is the
one we work in. Today's repo, `ChromeQ/davbar`, is archived and stays private, with
its history and pull requests.

## Decisions (2026-12-12)

1. **The whole project, not just the decoder.** The decoder's folders,
   `app/rapt-laser` and `esp32/lib/RaptLaser`, are self-contained and have their own
   tests. If the decoder ever gets its own repo, this project will use it as a
   package, so there's only ever one copy of it.
2. **A new repo with one initial commit, not this repo made public.** One commit
   is checked far more easily than every commit in a history, and this repo's pull
   requests keep the old commits readable on GitHub even after a history rewrite.
3. **The name `rapt-laser-keg-display`,** so it turns up in searches for "rapt
   laser". (`rapt-laser-level-display` is someone else's project.) The old repo
   keeps `ChromeQ/davbar`, so nothing is renamed.
4. **The code keeps the name DavBar.** That covers its packages, the taps'
   `davbar-tapN.local` names and setup access points, and the Pi's `~/dev/davbar`.

### Your answers (2026-12-12)

5. **The licence:** MIT, with ChromeQ on the copyright line.
6. **The commit name and email:** ChromeQ, with GitHub's noreply address,
   `625203+ChromeQ@users.noreply.github.com`, which shows no email at all. This goes
   on the initial commit and every commit from this clone after it. Git takes both
   from this clone's settings, not from the SSH key, so the key stays as it is.
7. **The past plans (`docs/plans`):** they stay, as long as nothing in them is
   sensitive. Step 3 reads them all for that.
8. **The taps:** nothing on them changes in this work.
9. **No gitleaks.** Check 3 is my own search for secret-like strings instead.

## Design

### What goes public

Only the files Git tracks on `master` once this work's pull request is merged.

- **How the commit is made:** from `master`'s own tree, with `git commit-tree`. So
  ignored files such as `config/secrets.json`, `config/lasers.json`,
  `voice-service.env`, `esp32/builds` and `node_modules` can't come along.
- **How it's checked:** GitHub's copy is compared with `master` by its tree hash.

### What's checked

These checks run before the pull request, and again on `master` just before it goes
public:

1. **The taps' passwords and the lasers' addresses.** The OTA and setup passwords
   live in the ignored `config/secrets.json`, and the lasers' Bluetooth addresses in
   the ignored `config/lasers.json`. Each value is searched for in every tracked
   file, and only the counts are printed. An address is searched for in either case,
   in either byte order, and with anything between its bytes: colons, dashes, `%3A`,
   spaces, `0x` or nothing. No password was found on 2026-12-12, and no address on
   2026-12-13.
2. **The Pi's private values.** These are only on the Pi, so you run one command
   there. It searches the branch for each value and prints only names and counts.
   The values:
   - the DuckDNS token and home name, the taps' addresses, and the proxy login and its
     hash, in `/opt/caddy/.env`
   - the voice service token, in `voice-service.env`
   - Home Assistant's `secrets.yaml`
3. **Secret-like strings** (decision 9). Every tracked file is searched for:
   - the patterns of common keys and tokens: GitHub, cloud providers, Slack, Stripe,
     JWTs, private key blocks, password hashes
   - `password`, `token`, `secret` and `key` assignments with a value, rather than a
     placeholder or a variable
   - long random-looking strings

   Each hit is looked at by eye.
4. **Personal details.** That means emails, names, home folder paths, keys and
   tokens. None were found on 2026-12-12. The past plans and docs are also read in
   full, for anything about the home or the people in it that shouldn't be public
   (decision 7).
   - The test picture has no metadata apart from its dates. The wiring photo had the
     phone's location in it, so the README's copy is saved with no metadata at all.
   - The docs' addresses are private ones (`192.168.0.x`), which mean nothing
     outside the home.
5. **The commit itself.** Its author and committer use decision 6's email, and its
   message holds nothing private.

### Changes first

These go in one pull request into today's repo:

- **`LICENSE`**, as decision 5 says.
- **The README's opening,** for someone arriving from a search:
  - that this is unofficial, not KegLand's
  - the parts:
    - Seeed Studio XIAO ESP32-S3 (SKU 113991114)
    - Waveshare 4inch e-Paper HAT+ (E), Spectra 6, 600 x 400 (SKU 27367, with its
      driver board)
    - a RAPT Laser Level Sensor in each keg
  - the screen's wiring, from `esp32/src/DEV_Config.h`, with the cable's colours and
    a photo
  - where the decoder is, for anyone who only wants that
- **The Pi's clone.** A public repo needs no key to clone.
  - `docs/voice-service.md`'s Setting it up steps 1 and 2 become a single step:
    `git clone https://github.com/ChromeQ/rapt-laser-keg-display.git ~/dev/davbar`.
  - Its Updating it section loses its deploy key lines, and so does
    `pi/README.md`.
- **Anything else that names `ChromeQ/davbar`** gets the new name, apart from the
  past plans, which stay as written.
- **The lasers' addresses leave the repo.** Each sensor broadcasts its address
  wherever it is, so a published address could be matched to a place.
  - `config/lasers.json` is ignored, like `config/secrets.json`, and
    `config/lasers.example.json` has made-up addresses (`CA:FE:00:00:00:01` to `03`).
  - The build uses the example when there's no `config/lasers.json`, and says so.
    The web app's laser picker lists every laser it hears, so anyone can find their
    own addresses there.
  - The docs, code comments and tests use the made-up addresses, inside the captured
    broadcasts too.
- **The licence texts** of the fonts and Lucide, copied unchanged from their packages
  into `licenses`.

### Going public

1. **The repo.** Create `ChromeQ/rapt-laser-keg-display`, public and empty, with no
   README or licence from GitHub.
   - Its description names the product and says the project is unofficial.
   - Its topics: `rapt`, `kegland`, `keg`, `kegerator`, `homebrew`, `e-ink`,
     `epaper`, `esp32`, `esp32-s3`, `home-assistant`, `taplist`.
2. **The commit.** Make it from `master`'s tree and push it as `master`. Check that
   GitHub's commit has the same tree hash.
3. **The settings.** Copy today's repo's settings, then turn on what a public repo
   gets free:
   - a `master` ruleset: changes only through pull requests, no force pushes, and no
     deleting `master`
   - secret scanning with push protection, so GitHub refuses a password pushed by
     mistake

   Issues stay on. You can turn them off at any time.
4. **A fresh clone,** in a temporary folder. `pnpm install`, `pnpm test` and the
   firmware's native tests should all pass, which shows the project works without
   the ignored files.

### Moving over

- **The laptop:**
  - Its remote changes to the new repo, and its `master` is reset onto the new
    commit. The files are the same, so nothing on disk changes, and ignored files
    stay where they are.
  - Decision 6's email is set for this clone.
  - The folder keeps its name.
- **The Pi.** You run each command, one at a time.
  - Its remote becomes the https address. After a fetch, its `master` is reset onto
    the new commit.
  - The files are the same here too, so nothing restarts.
    `sudo pi/setup.sh --check` confirms it.
  - Then the deploy key is removed from GitHub and from the Pi's `~/.ssh`.
- **The old repo** is archived last, once nothing fetches from it. It becomes
  read-only and stays private, with its history and pull requests there to look
  things up in.

### Never shown

Nothing the checks search for is ever printed: not in the terminal, the pull request
or this plan. Only names and counts are shown.

## Steps

1. **This plan.** You answer decisions 5 to 8.

   Done 2026-12-12. You also chose no gitleaks (decision 9).
2. **The changes:** `LICENSE`, the README's opening, and the Pi's clone in the
   docs. Check: every link in the changed files works, and nothing outside the past
   plans mentions the deploy key.

   Done 2026-12-12.
   - **The README** now has:
     - a line saying the project is unofficial
     - a Hardware section with the parts, the wiring table and a photo of the wiring
     - a "Reusing the decoder" section
     - a Licence section listing what's from others: Waveshare's screen driver, the
       fonts (SIL Open Font License and Apache 2.0, with their entries inside each
       file) and Lucide's icons (ISC)
   - **The wiring:** VCC goes to 3V3, as Waveshare's manual says the board's signals
     follow its supply. Your photo of a tap's wiring (2026-12-13) shows all nine wires
     match the table, VCC included. The README's copy is 1400px wide, with no
     metadata.
   - **The voice service's setup** is now two steps: the public clone, then the setup
     script. `pi/README.md` points to the clone step.
   - **The check:** every link in the three changed files works, and no deploy key,
     `github-davbar` or "private repo" is left outside the past plans.
3. **The checks on the branch.** I run checks 1, 3 and 4. You run check 2 on the
   Pi. Check: nothing is found. If anything is, it's fixed on the branch and checked
   again.

   Checks 1, 3 and 4 done 2026-12-12:
   - **Check 1:** neither password is in any tracked file.
   - **Check 3:** no real key or token. The hits were the lockfile's package
     checksums, test values, a public signing key's fingerprint and placeholders.
   - **Check 4:** all 15 Markdown files and 10 config files were read in full. Fixed
     on the branch:
     - Removed from the past plans: the home's Wi-Fi network names, a personal
       detail in the keg weighings, and two lines about the passwords and the
       example login.
     - `caddy.env.example`'s example login is now `tapper`, as in the tests.

     Kept: the private addresses, what the proxy makes reachable (the Caddyfile
     shows it anyway), and a link to a pull request in the old repo, which others
     can't open.

   Check 2 done 2026-12-13, on the Pi: no value from its files is on the branch.
   The only counts were Home Assistant's own example line and a word the code
   uses too, found in package files, configs, source and tests, never written as
   an address.
4. **The pull request,** with the decisions and the checks' results. You merge it.

   Opened 2026-12-12: pull request #13 in the old repo, with check 2's command for
   the Pi in its checklist.

   The review (2026-12-13) found two things the checks had missed, both fixed on the
   branch: the lasers' Bluetooth addresses, and the licence texts of the fonts and
   Lucide. Both are in Changes first above, and check 1 now covers the addresses.
   It also noted that the docs' public clone address doesn't work between the merge
   and step 6. That stays as it is: step 6 follows step 5 straight away, and the Pi
   already has its clone.
5. **The checks again,** on `master`, and its tree hash noted. Then I ask you before
   step 6, which can't be undone.
   - Pulling `master` deletes the laptop's `config/lasers.json`, as git stops
     tracking it. I put it back from the commit before.

   Done 2026-12-13. You merged pull request #13 through me and said to go on with the
   rest of the plan, so that was your yes to step 6.
   - `master`'s tree is exactly the reviewed branch's: `914f2c04c2797ae0b09633b2e6aa811e45fe0d7d`.
   - Checks 1 and 4 found nothing, the laptop's `config/lasers.json` was put back, and
     check 3's hits were the same as on the branch.
   - Check 2 wasn't run again on the Pi. Nothing added since it ran has the shape of
     the Pi's values: no addresses, IDs, hashes or long tokens beyond the made-up
     captures.
6. **Going public,** including the fresh clone.

   Done 2026-12-13:
   - Commit `2eb4450`, with no parent and decision 6's name and email. GitHub's copy
     has the same tree hash.
   - The description, the topics, and the wiki off as in the old repo.
   - The `master` ruleset (pull requests only, no force pushes, no deleting) and
     secret scanning with push protection. GitHub's scan found nothing.
   - A fresh clone, logged out, passed `pnpm install`, `pnpm test` (763 tests) and
     the native firmware tests (177).
7. **The laptop moves over.**

   Done 2026-12-13. Its remote is the new repo and its `master` is on `2eb4450`.
   Nothing on disk changed. Its old branch was deleted, so no old history can be
   pushed to the new repo by mistake.
8. **The Pi moves over.** You run the commands.

   Done 2026-12-13. The https remote, a fetch and a reset onto `2eb4450`, and its four
   old branches deleted. `sudo pi/setup.sh --check` passed everything, and nothing
   restarted.
9. **The old repo is archived and the deploy key removed.** I ask you first.

   Done 2026-12-13, as part of your go-ahead. The deploy key is gone from GitHub and
   from the Pi's `~/.ssh`, and `ChromeQ/davbar` is archived, read-only and private.
10. **Your checks:**
    - The new repo in a private browser window, logged out: the README with its
      parts and wiring, and the licence.
    - This plan marked done, through a pull request in the new repo.

## Not in this work

- Splitting the decoder into a repo of its own. Decision 1 says how, if that ever
  happens.
- Renaming DavBar in the code (decision 4).
- The old repo's history and pull requests, which stay private.
- Any change on the taps (decision 8).
