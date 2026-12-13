# The web app

Each tap serves the web app at `http://<hostname>-<deviceId>.local` (for example
`http://davbar-tap1.local`), as one gzipped page, and from outside the house through
the home's proxy (see [Away from home](#away-from-home)). A large badge in the
header says which tap it is, with a dropdown linking to the other taps' pages, built
from the profiles in `config/`. The code is in `app/web`.

The page has two parts: Compose, where the picture is made, and the preview, which
shows the whole screen as the tap will draw it. Nothing reaches the screen until
Upload to display. On a tap with no laser on purpose, where the picture is the whole
screen, Compose shows the whole screen too: the square in its middle, the bands above
and below. Compose's picture stays at the top of the window while its controls scroll
under it, smaller on a short window or a phone, and smaller still while a phone's
keyboard is open. Side by side, the preview's picture stays too, with Upload and
developer mode's test values scrolling under it, smaller on a short window but never
for what's under it. On a phone the preview scrolls with the page.

## Compose

Compose takes an image of any size and zooms it into the 400 x 400 square, with lines
of text over it if wanted ([below](#lines-of-text)), or makes a picture of lines
alone. Ways to give it an image:

- Browse for a file, or drop one on the image (including an image dragged from
  another tab).
- The "Paste an image or its address" field: pasting an image's address loads it
  straight away, and so does typing one and pressing Enter. Pasting a picture (Copy
  Image, or a screenshot) loads it too, on a laptop or a phone.
- Ctrl+V anywhere on the page, outside a text field.
- The Library (below).

A failed address keeps the current image and says why: the site doesn't let other
pages read its images, the address is a page rather than an image, or the status the
site answered with. KegLand's product images can be read; their product pages can't.

Zoom:

- Fit shows the whole image, with a background in the gaps; Fill covers the square.
- The Zoom slider goes from the case's window up to 3 times Fill, on a log scale, with
  marks at Fit and Fill that it snaps to within 3%.
- The Frame dropdown fits the image to the case's window: Frame: W for its width,
  Frame: H for its height. The slider snaps to these too.
- Where the image is bigger than the square, dragging it chooses which part shows,
  and zooming keeps the same point in the middle. A new image starts at Fit, or at
  Fill if the last one was at Fill.

The Background tool shows whenever the image leaves gaps, or with no image, once
there's a line: a solid colour (white to start), a linear gradient (top to bottom) or
radial gradient (out from the middle) with a button to swap the colours, or with an
image, the same image blurred behind it. On a tap with no laser on purpose, the image
starts on its own blurred copy, filling the bands above and below it, until another
background is picked. Each colour has a colour box for any colour, the screen's six
colours as swatches, as they come out clean while other colours are dithered, and an
eyedropper: desktop Chrome's own, which picks from anywhere on screen, or elsewhere a
click on the picture. A line's colours use the same picker.

The image is optional. With none, "Add a line" makes a picture of words: the
background with the lines over it, the first line in the middle, then above and below
it. An image added then keeps the lines; a new image in place of another starts with
none. Remove image, beside Library, takes the image away and keeps the lines and the
background. A picture with no image isn't saved to the library: a beer's ID comes from
its picture without the lines, so two of words on white would be one beer. The bin
beside Compose's heading, Reset Compose, clears the image, the lines and the
background picked.

"Edit the picture on the tap", in Compose's empty box, loads what the tap shows, so
it can be changed. For a beer, that's its original from the library, as it was before
the six colours, with its lines of text; for lines with no image or a keg state, it's
drawn again from how the page drew it; otherwise it's the tap's six-colour copy, as for
text sent from the old text mode, which wrote several lines in one box. If only the
beer's lines can't be read, it says so, to try again, rather than give the tap's copy
with the lines drawn into it. A beer is known by the library ID it was sent with
([How the page drew it](display.md#how-the-page-drew-it)); a picture sent without one
gives the tap's copy.

### Lines of text

Compose can put lines of text over the picture, such as the beer's name or its ABV,
which pictures from KegLand and elsewhere often lack, or make a picture of lines
alone. Under the image's settings, or with no image, under its address field:

- **Add a line** adds one, as many as wanted. A new line goes in the first free place
  of the top, the bottom and the middle, so "Berlin" and then "Lager" go above and
  below the picture. It starts as bold Roboto, 48px, Auto with an Auto outline.
- **Add ABV** adds "5.0% ABV" at the bottom centre, bold, Auto with an Auto outline,
  with "5.0" selected to type over, or just above a line already at the bottom. If
  there's an ABV line (one with a number and `%` in it), it selects its number
  instead.
- **Each line** has its text field, written in the line's font (at most 40
  characters, spaces too), and Delete. Spaces typed before or after the words move
  them in from the side they're aligned to, a space's width each, so `Berliner` and
  `   Lager`, both left, end near each other; in Cousine, where every character is as
  wide, a space moves the words a letter's width. The settings of the line picked
  last show under it: Left, Centre or Right; Up–down, from the top of the case's
  window to its bottom, snapping to the top, middle and bottom when dragged, and
  about 2 pixels a press of an arrow key; Size, 12 to 120px; Font, Roboto, Gelasio (a
  serif), Cousine (a typewriter font) or Permanent Marker, and Bold (all but
  Permanent Marker); and Colour and Outline, each in the same colour picker as the
  background's: Auto, the screen's six colours, which come out clean, or any other
  from the colour box or the eyedropper, the outline also None. Another colour is
  mixed from the six in dots, as the screen mixes any colour, but only inside the
  letters, whose edges stay crisp; thin letters may break up. A colour picked that is
  one of the six is kept as it.
- **Thickness,** under Outline: Thin, Normal or Thick, about a twentieth, a twelfth or
  a seventh of the size each side, so it keeps in step when the size changes. It's at
  least 2 pixels, to show on the screen, so small letters' Thin is their Normal; Thick
  is always wider. A line starts Normal, as do lines kept from before there was a
  choice. With no outline it's greyed out, kept for when one is picked again.
- **Auto** (the swatch split white and black, with an A the other way round) picks
  black letters on a light picture and white on a dark one; an Auto outline is the
  other way round, white on light and black on dark. It goes by the picture behind the
  line, each time it's drawn: the mean brightness of its letters' box, with the switch
  at the grey where black and white stand out as much as each other (#767676 is
  light). So a line keeps reading when the picture is moved, or the beer is shown on a
  tap with no laser, where it may sit in a band.
- **On the picture,** Compose draws the lines over the image, with a dashed box round
  the line picked, taking in any spaces at its ends. Dragging a line moves it up or
  down; dragging anywhere else still moves the image.
- **In order,** top to bottom: the lines are listed as they are on the screen, and kept
  that way with the beer. A new line goes in its place, and a line moved past another
  takes its new place once it's let go, on the picture or the Up–down slider (with
  the keyboard, at each step), its settings still open. Where two lines meet, the
  lower one is drawn over the higher.

The lines stay 8px inside the case's window. A line too wide for it is drawn smaller
until it fits, and at 12px, squeezed narrower. Lines are drawn in order, so a later
one goes over an earlier one. On a tap with no laser on purpose they're placed on the
whole screen, so a line at the top or bottom goes in the bands, where Compose shows
them, to be picked and dragged as anywhere. The preview shows them as the tap will:
drawn crisp over the picture after its six colours are chosen, so the picture's dots
stop at the letters' edges.

Lines are kept with the beer, beside its picture rather than in it (see
[The Library](#the-library)), so a new batch's ABV is the same beer. A tap keeps up to
4 KB of lines with a beer, about 25 lines; past that, Upload to display is off until a
line is deleted. A picture with no image keeps its lines in how the page drew it
([the display](display.md#how-the-page-drew-it)), up to 2 KB, about 12 lines, by the
same rule. The keg boards have no lines.

## Preview

The preview shows the whole 400 x 600 screen: the picture in the tap's six colours,
dithered as the tap will show them, and a copy of the strip with the tap's live
readings. Until something new is composed, it shows the picture on the tap (`GET
/image`, labelled "On the tap"); Reset Compose goes back to it. A composed picture is
labelled "Ready", and "On the tap" once it's uploaded.

Red and yellow stripes show what the case's frame hides, see-through, with the
picture under them blurred, and a line along the window's edge. The button beside the
preview's heading turns them off, remembered by that browser.

The Laser button beside Upload to display shows the tap's laser, and opens the laser
picker: No laser first, then every laser in `config/lasers.json` with its dots and,
when heard recently, its reading, mode and when it was last heard. A laser in Eco may
not be heard yet, so check the dots on its lid. The picker also sets the mode this tap
expects:

- Smart (the default): the screen a few minutes behind a pour, the RAPT app works,
  batteries changed more often.
- Eco (Ultra Low Power): batteries last longer, the screen up to about an hour behind.

A laser in the other mode says how to fix it: "double-tap its Bluetooth button".
Picking a laser puts it in the preview, marked "not sent yet", and Upload to display
sends it with the picture, so the screen redraws once for both (see
[the display](display.md#a-picture-and-its-laser-together)).

## The Library

Every picture uploaded with an image is saved to that tap's library, apart from the
keg states, so each tap keeps a copy of every beer it has shown and a dead tap loses
nothing. A tap holds up to 30.

- The Library button opens one grid of thumbnails from all the taps, each beer once,
  last shown first, with its name, if it has one, and where and when it was last
  shown under it ("Tap 2 · 11 Nov"), and this tap's count ("12 of 30 on this tap").
  Picking one loads it into Compose. Any tap that couldn't be reached is listed.
- A beer picked from the library and uploaded unchanged goes back as its own JPEG, so
  it stays the same beer (its ID is its JPEG's CRC-32); zoomed, it's a new beer.
- A beer's lines of text are kept beside it, not in its JPEG, so changing them (a new
  batch's ABV) keeps the same beer. Upload to display saves the lines with this tap's
  copy, none taking its old ones away. Picking a beer from the Library, or "Edit the
  picture on the tap", brings back the lines it was last shown with: those of the copy
  shown last, as for its name. A new image in place of another starts with none (one
  added to lines alone keeps them), and Reset Compose clears them.
- A beer's name is what the voice service finds it by ("Update tap 1 to Berlin Lager
  from the library", see [the voice service](voice-service.md)). With an image, the
  Name field under the picture's source fills in as a picture loads: from a file's or
  an address's name, `berlin-lager.png` giving "Berlin Lager"; nothing for a camera's
  or screenshot's name (`IMG_1234`, `PXL_…`, `Screenshot …`) or a pasted picture; and
  a library beer's own name. Change it before uploading if it's wrong. The name goes
  with the save, and names a beer the tap has without one, but never renames one.
- To rename a beer, tick just that one, then "Rename": the name field starts with its
  name, and Save names it on every tap that has it. Saved empty, it has no name. A tap
  that couldn't be reached keeps the old name, and the grid says so; the grid shows
  the name on the copy shown last that has one. A name is at most 40 characters, on
  one line, and the Keg empty and Keg ready boards have none.
- To remove beers, tick them (the round tick in each corner, on hover with a mouse),
  then "Remove 3". It asks once more ("Their pictures can't be got back"), then asks
  each tap to remove the ones it has. A tap that couldn't be reached keeps its copies,
  and the grid says so.
- When this tap is full, the picture still goes to the screen, and the upload's
  message says it wasn't saved, with "Make room…": the grid on this tap's beers,
  ready to choose, then "Remove 2 and save". Nothing is ever removed automatically,
  as the oldest beers may be the ones made most often.

The page does the image work: it saves the composed square, before the six colours,
as a JPEG of at most 70 KB, lowering the quality until it fits, with a 200 x 200
thumbnail of at most 16 KB. The tap only stores, lists, names and removes them, and
keeps each beer's lines unread (`GET /library`, `GET /library/<id>.lines`, `POST
/library`, `POST /library/name`, `POST /library/remove`, see the
[firmware README](../esp32/README.md#routes)).

## Keg states

Two boards always come first in the Library: "Keg empty" and "Keg ready" (cleaned and
ready to fill). They can't be ticked or removed, and they're never saved to the
library. Nothing switches to them automatically; the strip still shows the laser's
reading.

Each is a pub chalkboard: black with a double white border, a worn rubber stamp
across the middle (red KEG EMPTY or green KEG READY), a line in chalk above it (white
when empty, yellow when ready) and the date below ("Kicked 9 Nov" or "Cleaned 9 Nov").

- The line comes from the lists in `config/keg-lines.json`, never the one taken last
  time (remembered by each browser for each tap). Lines can be added there without
  changing code. The build checks each one: at most 24 characters, as longer lines
  shrink too small to read, and only characters the chalk font has.
- While a keg state is in Compose, its date and line show in place of the zoom: a
  date field (never after today) with Today and Yesterday, Another line, and a Line
  field for a one-off message, with a count of its characters. A typed line follows
  the same rules (`web/src/keg-line-rules.ts`, shared with the build's check) and isn't
  added to the list.
- The page draws the board when a state is picked, so the date is that day. A keg
  kicked last night with the screen updated in the morning: Edit the picture on the
  tap, Yesterday, then Upload to display.

## Developer mode

A switch in the settings menu, off by default and remembered by each browser for each
tap, adds Test values under the preview: the percentage and litres (linked, as the tap
works them out), temperature, battery, the mode warning, No signal, No reading, and
Setup help (Off, 1 or 2). The percentage, temperature and battery each have a slider
beside their box: the temperature's goes from -10 to 30°C, in tenths, while its box
takes the tap's -20 to 50. Known empty turns off the percentage, litres and
temperature, as the tap then shows `0%`, `0.0L` and no temperature. The preview shows
them, with a red border, and "Show on device" sends them to the tap for 5 minutes (see
[the display](display.md#test-values)). While the tap shows test values, a countdown and
"Back to live" show under the preview, with or without developer mode.

## Settings

The menu has Status, Force refresh, Download log (a CSV file), Reboot and Factory
reset. Factory reset asks first, saying it clears Wi-Fi, the laser and the screen
image and restarts in setup, with two boxes, unticked: "Also clear the log" and "Also
clear this tap's beer library" (copies on other taps stay).

## Fonts

Roboto is built into both pages, so the setup page (whose phone has no internet)
always has it. The app page also has Permanent Marker (Apache License 2.0), the keg
states' chalk, and Gelasio and Cousine (SIL Open Font License), for lines of text. The
voice service draws with the same files. Each is trimmed to the weights
and characters used: Roboto, Gelasio and Cousine to ASCII, Latin-1 and common
punctuation, which all three have, and Permanent Marker to what the keg lines may use.
`pnpm fonts:subset` makes them, and checks each has its characters. They add about
100 KB to the app page, of the 512 KB each tap keeps its pages in.

## Away from home

From outside the house, the taps are reached through a reverse proxy on the home's
always-on Pi (Caddy). It asks for a login and forwards one port to each tap
(`remotePort` in the tap's profile: 2724 for Tap 1, 2725 for Tap 2, 2726 for Tap 3),
over https. The home's name finds the Pi from inside the house too, so the same
address works there.

A page opened that way reaches the other taps the same way: the dropdown links to
the same name at their ports, and the Library asks them there, sending the login.
Opened by a `.local` name or an address, everything stays on the `.local` names. The
home's name isn't stored anywhere; the page uses whatever name it was opened at.

The browser asks for the login once for each tap, as each port is a separate site
to it. The Library asks for the login of each tap the browser hasn't logged in to
yet, and waits up to 2 minutes for it (at home, it gives up on a tap after 6s). If a
login is cancelled, it says which taps to open to log in.

The taps themselves have no login, so the proxy's is what keeps strangers away from
them: never forward a port straight to a tap.

The proxy's setup is in [`pi/caddy`](../pi/caddy/etc/Caddyfile), with the home's name,
the taps' addresses and the login kept on the Pi ([the Pi](../pi/README.md)).

## Phones

The page works on a phone on the same Wi-Fi. If Chrome on Android can't reach a tap
or even the router, check its Nearby devices permission (Android's local network
permission): turning it off and on again fixed it once. A VPN without access to the
local network hides the `.local` names too, but not the home's proxy. A phone sharing
its own hotspot can't look up the `.local` names, so use the tap's address there.
