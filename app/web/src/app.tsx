import {
  StrictMode,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Download,
  Frame,
  FlaskConical,
  Gauge,
  ImageOff,
  ImageUp,
  Library,
  LoaderCircle,
  Power,
  RefreshCw,
  RotateCcw,
  Settings,
  Shuffle,
  Trash2,
} from 'lucide-react';

import { encodeSpectra6 } from '@chromeq/davbar-spectra6';
import { BackgroundPicker } from './background-picker';
import { deviceConfig } from './device-config';
import {
  fetchImage,
  imageAddress,
  imageFile,
  isImageAddress,
  NOT_AN_IMAGE_ADDRESS,
} from './image-source';
import { LaserDots, LaserPicker, useLaserPicker } from './laser-picker';
import {
  beerIdOf,
  beerOnScreen,
  beerPictures,
  fetchBeerFile,
  fetchBeerLines,
  fetchTapLibrary,
  MAX_NAME_LENGTH,
  nameFromAddress,
  nameFromFile,
  nameProblem,
  saveBeer,
  thumbnailOf,
  tidyName,
  type SaveResult,
  type TapBeer,
} from './library';
import { lineLength, MAX_LINE_LENGTH, tidyLine, typedLineProblem } from './keg-line-rules';
import { kegLines } from './keg-lines';
import {
  dateFieldValue,
  drawKegState,
  kegDate,
  kegDateWord,
  kegStateName,
  kegStatePicture,
  pickLine,
  rememberLine,
  yesterday,
  type KegState,
} from './keg-states';
import { LibraryDialog, thisTap, thisTapLibrary } from './library-dialog';
import {
  byLaserNumber,
  chooseLaser,
  fetchChosenLaser,
  laserName,
  modeLabel,
  NO_LASER,
  readTapLaser,
  type ChosenLaser,
  type TapLaser,
  type LaserItem,
} from './lasers';
import {
  pendingSentPick,
  pickedStripValues,
  pickedTapLaser,
  pickQuery,
  sentLaserMessage,
  tapHasPick,
  type LaserPick,
} from './laser-pick';
import {
  backgroundColours,
  CENTRED,
  defaultImageBackground,
  drawImageInSquare,
  fillZoom,
  FIT_ZOOM,
  BAND_HEIGHT,
  hasGaps,
  IMAGE_SIZE,
  overflows,
  paintBackground,
  panBy,
  SCREEN_HEIGHT,
  SCREEN_WIDTH,
  screenPixels,
  zoomFromSlider,
  visibleSquare,
  windowZoom,
  zoomSlider,
  type Background,
  type BackgroundColour,
  type Pan,
} from './screen';
import { drawStrip, HIDDEN_X, HIDDEN_Y, STRIP_SIZE } from './strip';
import {
  draggedLineY,
  keptLines,
  drawTextLines,
  hasBold,
  layoutLines,
  LINE_FONTS,
  lineAtPoint,
  linePaint,
  linesInOrder,
  linesText,
  settleLines,
  stampTextLines,
  textLinePixels,
  usableLines,
  type LinePlace,
  type LinesState,
  type TextLine,
} from './text-lines';
import { TextLinesPanel, type LinePart } from './text-lines-panel';
import { showLiveValues, showSetupHelpTest, showTestValues, useStripState } from './strip-values';
import { sourceText, type PictureSource } from './picture-source';
import {
  fetchTapImage,
  fetchTapImageInfo,
  isOnTheTap,
  tapPictureBlob,
  type TapImageInfo,
} from './tap-image';
import { TapSwitcher } from './tap-switcher';
import {
  DEFAULT_TEST_INPUTS,
  readTestInputs,
  showsSetupHelp,
  testEndsAt,
  type SetupHelpScreen,
  type TestInputs,
  type TestRequest,
} from './test-values';
import { fetchSetupHelp } from './setup-help';
import { loadDeveloperMode, saveDeveloperMode, TestValuesPanel } from './test-values-panel';

// Whether the preview shows what the case's frame covers, remembered by this
// browser for each tap's page. On unless turned off, and if the browser keeps
// nothing.
const SHOW_FRAME_KEY = 'davbar-show-frame';

const loadShowFrame = () => {
  try {
    return window.localStorage.getItem(SHOW_FRAME_KEY) !== 'off';
  } catch {
    return true;
  }
};

const saveShowFrame = (on: boolean) => {
  try {
    if (on) {
      window.localStorage.removeItem(SHOW_FRAME_KEY);
    } else {
      window.localStorage.setItem(SHOW_FRAME_KEY, 'off');
    }
  } catch {
    // Not remembered: it still changes for this page.
  }
};
import './common.style.css';
import './app.style.css';

const IMAGE_UPLOAD_URL = '/image';

type SourceFrame = {
  // The 400 x 400 square: the picture saved to the library.
  pixels: Uint8ClampedArray;
  // On a tap with no laser on purpose, the whole 400 x 600 screen, which is sent
  // instead: the square in the middle with its background above and below
  // (docs/display.md, No laser on purpose). Otherwise null.
  whole: Uint8ClampedArray | null;
};

// A beer's picture and thumbnail for the library, and its ID, or why they
// couldn't be made.
type LibraryFiles = { picture: Blob; thumbnail: Blob; id: string } | { problem: string };

// The fonts lines of text are drawn in, loaded before they're drawn: a canvas
// doesn't redraw itself when a font arrives, and would keep a fallback.
const loadLineFonts = () =>
  Promise.all(
    LINE_FONTS.flatMap((font) =>
      (hasBold(font) ? [400, 700] : [400]).map((weight) =>
        document.fonts.load(`${weight} 40px "${font}"`)
      )
    )
  );

type UploadState = 'idle' | 'uploading' | 'success' | 'error';

// The Name field's name as it's saved: tidied, or none if the tap would turn it
// down.
const savedName = (typed: string) => {
  const name = tidyName(typed);

  return nameProblem(name) ? '' : name;
};

// Added to the upload's success message.
const librarySaveNote = (save: SaveResult | null) => {
  switch (save?.outcome) {
    case 'saved':
      return " It's saved in this tap's library too.";
    case 'already-saved':
      return " It's in this tap's library already.";
    case 'full':
      return " It wasn't saved in this tap's library, as the library is full.";
    case 'failed':
      return ` It wasn't saved in this tap's library: ${save.message.charAt(0).toLowerCase()}${save.message.slice(1).replace(/\.$/, '')}.`;
    default:
      return '';
  }
};
// What Upload to display says it sent.
const sentMessage = (
  sent: { picture: boolean; laser: TapLaser | null; before: TapLaser | null } | null,
  save: SaveResult | null
) => {
  const laser = sent?.laser ? ` ${sentLaserMessage(sent.laser, sent.before)}` : '';

  return sent?.picture === false
    ? `The laser was sent.${laser}`
    : `The display image was uploaded successfully.${librarySaveNote(save)}${laser}`;
};
type ApiResult = {
  success: boolean;
  message: string;
};
type DeviceStatus = {
  hostname: string;
  ip: string;
  wifi: {
    ssid: string;
    rssi: number;
  };
  image: {
    updated: string | null;
    size: number;
  };
  uptime: number;
  firmware?: string;
  gitCommit?: string;
  gitDirty?: boolean;
  memory?: {
    free: number;
    lowest: number;
  };
  laser?: ChosenLaser | null;
  noLaser?: boolean;
  lasers?: LaserItem[];
  library?: {
    count: number;
    capacity: number;
  };
};

const isApiResult = (value: unknown): value is ApiResult =>
  typeof value === 'object' &&
  value !== null &&
  'success' in value &&
  typeof value.success === 'boolean' &&
  'message' in value &&
  typeof value.message === 'string';

const isDeviceStatus = (value: unknown): value is DeviceStatus => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate: Partial<DeviceStatus> = value;

  return (
    typeof candidate.hostname === 'string' &&
    typeof candidate.ip === 'string' &&
    typeof candidate.wifi === 'object' &&
    candidate.wifi !== null &&
    typeof candidate.wifi.ssid === 'string' &&
    typeof candidate.wifi.rssi === 'number' &&
    typeof candidate.image === 'object' &&
    candidate.image !== null &&
    (typeof candidate.image.updated === 'string' || candidate.image.updated === null) &&
    typeof candidate.image.size === 'number' &&
    typeof candidate.uptime === 'number'
  );
};

const formatUptime = (totalSeconds: number) => {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);

  return [
    days > 0 ? `${days}d` : null,
    hours > 0 || days > 0 ? `${hours}h` : null,
    minutes > 0 || hours > 0 || days > 0 ? `${minutes}m` : null,
    `${seconds}s`,
  ]
    .filter(Boolean)
    .join(' ');
};

// The Status dialog's line for a laser, with everything the tap knows about it.
const formatLaser = (laser: LaserItem) => {
  if (laser.lastHeardSeconds === null) {
    return `${laser.address} · not heard yet`;
  }

  const reading = laser.reading;

  return [
    laser.address,
    reading ? `${reading.distanceMm} mm` : 'no reading yet',
    reading ? `${reading.litres.toFixed(1)} L` : null,
    reading ? `${reading.percent}%` : null,
    reading?.mode,
    reading && reading.batteryPercent !== null
      ? `battery ${reading.batteryPercent.toFixed(1)}%`
      : null,
    reading && reading.temperatureC !== null ? `${reading.temperatureC.toFixed(1)}°` : null,
    laser.rssi === null ? null : `${laser.rssi} dBm`,
    `heard ${formatUptime(laser.lastHeardSeconds)} ago`,
  ]
    .filter(Boolean)
    .join(' · ');
};

const formatChosenLaser = (laser: ChosenLaser | null, noLaser = false) =>
  laser ? `${laserName(laser)} · ${modeLabel(laser.mode)}` : noLaser ? 'No laser' : 'None chosen';

type LaserDialogProps = {
  // The page's pick, if it hasn't been sent
  start: LaserPick | null;
  onClose: () => void;
  onPick: (pick: LaserPick) => void;
};

// Its own component so the tap only searches every laser while it's open. The
// choice goes in the preview, and "Upload to display" sends it (docs/display.md,
// A picture and its laser together).
const LaserDialog = ({ start, onClose, onPick }: LaserDialogProps) => {
  const picker = useLaserPicker(start);

  const use = () => {
    const pick = picker.pick();

    if (pick) {
      onPick(pick);
      onClose();
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="app-modal laser-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="laser-modal-title"
        aria-describedby="laser-modal-description"
      >
        <div className="modal-icon settings-modal-icon" aria-hidden="true">
          <Gauge size={22} strokeWidth={1.8} />
        </div>
        <h2 id="laser-modal-title">{deviceConfig.deviceName}'s laser</h2>
        <p id="laser-modal-description">
          Choose the laser in this tap's keg and its mode. The preview shows it, and Upload to
          display sends it to the tap.
        </p>
        <LaserPicker picker={picker} />
        <div className="modal-actions laser-modal-actions">
          <button className="modal-button" type="button" autoFocus onClick={onClose}>
            Cancel
          </button>
          <button
            className="modal-button primary-modal-button"
            type="button"
            disabled={picker.address === null}
            onClick={use}
          >
            Use
          </button>
        </div>
      </div>
    </div>
  );
};

const formatImageUpdated = (updated: string | null) => {
  if (!updated) {
    return 'Not available';
  }

  const date = new Date(updated);

  return Number.isNaN(date.getTime()) ? updated : date.toLocaleString();
};

function getCanvasContext(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context) {
    throw new Error('Canvas is not supported by this browser.');
  }

  return context;
}

const App = () => {
  const sourceCanvasRef = useRef<HTMLCanvasElement>(null);
  // The lines of text, drawn over the image in Compose, apart from it, so the
  // library never keeps them.
  const linesCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // The chosen image at its own size, so zooming and dragging can redraw it.
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [zoom, setZoom] = useState(FIT_ZOOM);
  const [pan, setPan] = useState<Pan>(CENTRED);
  // The background: it fills the image's gaps, or with no image, it's the picture
  // behind the lines. null until one is picked, so it follows the layout
  // (imageBackground).
  const [pickedImageBackground, setImageBackground] = useState<Background | null>(null);
  // After an eyedropper button, in browsers without Chrome's eyedropper: the next
  // click on the picture takes the colour for this one of the background's
  // colours, or of the open line's.
  const [pickingColour, setPickingColour] = useState<
    { for: 'background'; colour: BackgroundColour } | { for: 'line'; part: LinePart } | null
  >(null);
  // While dragging a filled image: where the pointer last was.
  const dragFrom = useRef<{ x: number; y: number } | null>(null);
  // The picture drawn in the square, and which image it was drawn from, or null
  // for the background alone.
  const [imageFrame, setImageFrame] = useState<
    (SourceFrame & { image: ImageBitmap | null }) | null
  >(null);
  // The image field: the chosen file's name, or an address being typed or loaded.
  const [imageSource, setImageSource] = useState('');
  const [loadingImage, setLoadingImage] = useState(false);
  // Counts loads, so of several at once the last one asked for wins.
  const loadCount = useRef(0);
  const [error, setError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const [pendingReset, setPendingReset] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [status, setStatus] = useState<DeviceStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [refreshDialogOpen, setRefreshDialogOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshResult, setRefreshResult] = useState<ApiResult | null>(null);
  const [rebootDialogOpen, setRebootDialogOpen] = useState(false);
  const [rebooting, setRebooting] = useState(false);
  const [rebootResult, setRebootResult] = useState<ApiResult | null>(null);
  const [factoryResetDialogOpen, setFactoryResetDialogOpen] = useState(false);
  const [clearLog, setClearLog] = useState(false);
  const [clearBeers, setClearBeers] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [factoryResetResult, setFactoryResetResult] = useState<ApiResult | null>(null);
  const [laserDialogOpen, setLaserDialogOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  // The beer picked from the library, while its picture is in Compose: sent
  // unchanged, its own JPEG goes back to the library, so it keeps its ID.
  const [libraryPick, setLibraryPick] = useState<{
    id: string;
    picture: Blob;
    image: ImageBitmap;
  } | null>(null);
  // A keg state picked from the library, while its picture is in Compose: it
  // isn't saved to the library, as it's drawn afresh each time. Its line and date
  // draw it again on the whole screen of a tap with no laser.
  const [kegPick, setKegPick] = useState<{
    image: ImageBitmap;
    state: KegState;
    line: string;
    date: Date;
  } | null>(null);
  // The keg state's line as it's being typed in Compose. The board takes it
  // tidied (tidyLine), and keeps the last line that works while it can't. null
  // shows the board's own line.
  const [typedLine, setTypedLine] = useState<string | null>(null);
  // The Name field: the name a picture with an image is saved to the library
  // under, filled in as it loads (docs/web-app.md, The Library), as typed.
  const [beerName, setBeerName] = useState('');
  // The lines of text over the picture, as being edited (docs/web-app.md,
  // Lines), and the one whose settings show, kept together so that putting the
  // lines back in order keeps the same one open (settleLines); and whether their
  // fonts have loaded.
  const [lineState, setLineState] = useState<LinesState>({ lines: [], open: null });
  const textLines = lineState.lines;
  const openLine = lineState.open;
  const setTextLines = (next: TextLine[] | ((lines: TextLine[]) => TextLine[])) =>
    setLineState((state) => ({
      ...state,
      lines: typeof next === 'function' ? next(state.lines) : next,
    }));
  const setOpenLine = (open: number | null) => setLineState((state) => ({ ...state, open }));
  // Once a line is let go: top to bottom again, as the latest move left them.
  const settleTextLines = () => setLineState(settleLines);
  const [lineFontsReady, setLineFontsReady] = useState(false);
  // While dragging a line: which, where the pointer and the line started, and
  // its box then.
  const dragLine = useRef<{
    index: number;
    fromY: number;
    lineY: number;
    box: LinePlace['box'];
  } | null>(null);
  const [overLine, setOverLine] = useState(false);
  // What happened to the library copy of the last beer sent.
  const [librarySave, setLibrarySave] = useState<SaveResult | null>(null);
  // What the last Upload to display sent: a picture, the laser, or both, and the
  // tap's laser before it.
  const [sent, setSent] = useState<{
    picture: boolean;
    laser: TapLaser | null;
    before: TapLaser | null;
  } | null>(null);
  // A beer sent that this tap's full library turned away, kept while there's a
  // chance to make room for it.
  const [unsavedBeer, setUnsavedBeer] = useState<{
    picture: Blob;
    thumbnail: Blob;
    name: string;
    lines: string;
  } | null>(null);
  const [makingRoom, setMakingRoom] = useState(false);
  const { strip, refresh: refreshStrip } = useStripState();
  // The tap's laser, from loading the page or sending, and from the strip's
  // answers after that, so a choice made from another page shows. undefined
  // until loaded.
  const [knownTapLaser, setKnownTapLaser] = useState<{ laser: TapLaser; at: number } | null>(null);
  const [tapLaserFailed, setTapLaserFailed] = useState(false);
  const tapLaser =
    strip?.tapLaser && (!knownTapLaser || strip.receivedAt > knownTapLaser.at)
      ? strip.tapLaser
      : knownTapLaser?.laser;
  // A laser picked for the preview, which Upload to display sends (docs/display.md,
  // A picture and its laser together). null once sent, or when the tap already has it.
  const [pickedLaser, setPickedLaser] = useState<LaserPick | null>(null);
  const pick = pickedLaser && !(tapLaser && tapHasPick(pickedLaser, tapLaser)) ? pickedLaser : null;
  // A laser just sent, which the preview keeps showing until the tap's strip has it
  const [sentPick, setSentPick] = useState<{ pick: LaserPick; at: number } | null>(null);
  const pendingPick = pendingSentPick(sentPick, strip);
  // The preview shows the pick, or what the tap has.
  const shownLaser = pick ? pickedTapLaser(pick) : tapLaser;
  const chosenLaser = shownLaser?.laser;
  // No laser on purpose: the picture is the whole screen (docs/display.md, No
  // laser on purpose).
  const noLaser = shownLaser?.noLaser ?? false;
  const imageBackground = pickedImageBackground ?? defaultImageBackground(noLaser);
  // With no image, the background is the picture, and can't be the image
  // blurred: then it's the same colour, solid.
  const textBackground = useMemo(
    () =>
      imageBackground.style === 'blur'
        ? { ...imageBackground, style: 'solid' as const }
        : imageBackground,
    [imageBackground]
  );
  // The strip the tap will draw for the pick, or for a laser just sent
  const previewPick = pick ?? pendingPick;
  const pickedStrip = previewPick ? pickedStripValues(previewPick) : null;
  const [developerMode, setDeveloperMode] = useState(loadDeveloperMode);
  const [showFrame, setShowFrame] = useState(loadShowFrame);
  const [testInputs, setTestInputs] = useState<TestInputs>(DEFAULT_TEST_INPUTS);
  const [testRequest, setTestRequest] = useState<TestRequest | null>(null);
  const [sendingTest, setSendingTest] = useState<TestRequest['kind'] | null>(null);
  const [testError, setTestError] = useState('');
  const tapLaserNumber = pickedStrip?.laserNumber ?? strip?.values.laserNumber ?? 0;
  const tapMode = pickedStrip?.mode ?? strip?.values.mode ?? 'smart';
  // The test values keep the laser dots and mode icon, as the tap does.
  const test = useMemo(
    () => readTestInputs(testInputs, { laserNumber: tapLaserNumber, mode: tapMode }),
    [testInputs, tapLaserNumber, tapMode]
  );
  const testEnd = testEndsAt(strip, testRequest);
  // In developer mode the preview shows the test values; otherwise what the tap
  // will show: the picked laser's strip, or the tap's.
  const liveStripValues = developerMode
    ? test.strip
    : previewPick
      ? pickedStrip
      : (strip?.values ?? null);
  // The image the tap has stored, or null if it has none or couldn't send it.
  const [tapImage, setTapImage] = useState<Uint8Array | null>(null);
  // Developer mode's setup help, as the tap draws it, for the screen chosen.
  const setupHelpScreen = developerMode ? testInputs.setupHelp : null;
  const [setupHelp, setSetupHelp] = useState<{
    screen: SetupHelpScreen;
    bytes: Uint8Array | null;
    error: string;
  } | null>(null);
  const setupHelpShown =
    setupHelpScreen && setupHelp?.screen === setupHelpScreen ? setupHelp : null;
  // The lines of text, over the image or the background alone. A keg state has
  // none.
  const showingKeg = kegPick !== null && kegPick.image === image;
  const shownLines = useMemo(() => (showingKeg ? [] : textLines), [showingKeg, textLines]);
  const hasLines = usableLines(shownLines).length > 0;
  // With no image, a line makes the background a picture, shown in Compose as
  // soon as a line is added, and sent once one has words.
  const drawsBackground = image === null && shownLines.length > 0;
  const textOnly = image === null && hasLines;
  // The frame counts only while it's of the image composed, or of none.
  const sourceFrame =
    (image !== null || textOnly) && imageFrame?.image === image ? imageFrame : null;
  // The composed square, or the whole screen with no laser, in the panel's six
  // colours: these are the bytes uploaded.
  const encoded = useMemo(() => {
    if (!sourceFrame) {
      return { binary: null, error: '' };
    }

    try {
      return {
        binary: sourceFrame.whole
          ? encodeSpectra6(new Uint8Array(sourceFrame.whole), IMAGE_SIZE, SCREEN_HEIGHT).bytes
          : encodeSpectra6(new Uint8Array(sourceFrame.pixels), IMAGE_SIZE, IMAGE_SIZE).bytes,
        error: '',
      };
    } catch (encodingError) {
      return {
        binary: null,
        error: encodingError instanceof Error ? encodingError.message : 'Preview failed.',
      };
    }
  }, [sourceFrame]);
  // The lines are drawn over the picture's bytes, crisp (text-lines.ts), but
  // never in the square the library keeps.
  // Over the bytes being sent: the whole screen's, or the square's.
  const linesWholeScreen = Boolean(sourceFrame?.whole);
  // The picture behind the lines, as composed, which decides any Auto colour.
  const linesPicture = sourceFrame ? (sourceFrame.whole ?? sourceFrame.pixels) : null;
  const linePixels = useMemo(() => {
    if (!hasLines || !lineFontsReady) {
      return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = IMAGE_SIZE;
    canvas.height = linesWholeScreen ? SCREEN_HEIGHT : IMAGE_SIZE;

    return textLinePixels(getCanvasContext(canvas), shownLines, linesWholeScreen, linesPicture);
  }, [hasLines, lineFontsReady, linesPicture, linesWholeScreen, shownLines]);
  // Not ready until the lines are drawn over it, so it's never sent without them.
  const binary = useMemo(() => {
    if (!encoded.binary || !hasLines) {
      return encoded.binary;
    }

    return linePixels ? stampTextLines(new Uint8Array(encoded.binary), linePixels) : null;
  }, [encoded.binary, hasLines, linePixels]);
  // As the tap keeps them, or null when they're too much to keep with the beer
  const savedLines = linesText(shownLines);
  // Until something new is composed, the preview shows what the screen shows. The
  // setup help, chosen in developer mode, shows in place of either.
  const previewImage = setupHelpShown?.bytes ?? binary ?? tapImage;
  // A composed picture that's already on the tap, such as one just uploaded
  const composedOnTap = useMemo(
    () => binary !== null && isOnTheTap(binary, tapImage),
    [binary, tapImage]
  );
  const showingHelpPreview = Boolean(setupHelpShown?.bytes);
  const canPan = image !== null && overflows(image, zoom);
  // The part of the square the case's window shows, for zooming an image down
  // to fit it
  const visible = visibleSquare(noLaser);
  const slider = image ? zoomSlider(image, visible) : null;
  // Which of the window's sides the image is fitted to, if either
  const windowSide = !image
    ? null
    : zoom === windowZoom(image, visible, 'width')
      ? 'width'
      : zoom === windowZoom(image, visible, 'height')
        ? 'height'
        : null;
  // How the page drew what's in Compose, if it did, kept on the tap with it so
  // it can be drawn again for the other layout (docs/display.md, How the page
  // drew it): lines with no image, or a keg state. A keg state moved or zoomed
  // in the square isn't as it would be drawn again, so it's sent as a picture.
  const composedSource: PictureSource | null = textOnly
    ? { kind: 'text', background: textBackground, lines: keptLines(shownLines) }
    : showingKeg && (noLaser || (zoom === FIT_ZOOM && pan.x === CENTRED.x && pan.y === CENTRED.y))
      ? {
          kind: 'keg',
          state: kegPick.state,
          line: kegPick.line,
          date: kegPick.date.toISOString(),
        }
      : null;
  // Lines with no image are the picture: when they're too much for the tap to
  // keep with it, it isn't sent, as a beer whose lines are too many isn't.
  const sourceTooLong = composedSource !== null && sourceText(composedSource) === null;
  const previewKnownEmpty = !developerMode && composedSource?.kind === 'keg';
  const stripValues = useMemo(
    () =>
      previewKnownEmpty && liveStripValues
        ? { ...liveStripValues, knownEmpty: true, percent: 0, litresTenths: 0 }
        : liveStripValues,
    [previewKnownEmpty, liveStripValues]
  );
  // A background fills any gaps around the image, and on a tap with no laser,
  // the bands above and below it; with no image, it's behind the lines. The keg
  // states draw their own.
  const showBackground = !showingKeg && (image ? hasGaps(image, zoom) || noLaser : drawsBackground);

  // Picking stops when its colour picker goes away, so it doesn't come back on with it.
  if (
    pickingColour &&
    !(pickingColour.for === 'background'
      ? showBackground && backgroundColours(imageBackground.style).includes(pickingColour.colour)
      : openLine !== null && shownLines.length > 0)
  ) {
    setPickingColour(null);
  }

  const isUploading = uploadState === 'uploading';
  const uploadSucceeded = uploadState === 'success';
  const appModalOpen = pendingReset || uploadError !== null || isUploading || uploadSucceeded;
  const modalOpen =
    appModalOpen ||
    settingsOpen ||
    statusDialogOpen ||
    refreshDialogOpen ||
    rebootDialogOpen ||
    factoryResetDialogOpen ||
    laserDialogOpen ||
    libraryOpen ||
    makingRoom;

  useEffect(() => {
    fetchChosenLaser()
      .then((chosen) => setKnownTapLaser({ laser: chosen, at: Date.now() }))
      .catch(() => setTapLaserFailed(true));
    // Without it, the preview waits for something to be composed.
    fetchTapImage()
      .then((image) => setTapImage(image))
      .catch(() => setTapImage(null));
  }, []);

  useEffect(() => {
    if (!setupHelpScreen) {
      return;
    }

    let stopped = false;

    fetchSetupHelp(setupHelpScreen).then(
      (bytes) => {
        if (!stopped) {
          setSetupHelp({ screen: setupHelpScreen, bytes, error: '' });
        }
      },
      (fetchError) => {
        if (!stopped) {
          setSetupHelp({
            screen: setupHelpScreen,
            bytes: null,
            error: `The setup help can't be previewed: ${
              fetchError instanceof Error ? fetchError.message : 'the device did not answer.'
            }`,
          });
        }
      }
    );

    return () => {
      stopped = true;
    };
  }, [setupHelpScreen]);

  // Escape stops picking a colour from the image.
  useEffect(() => {
    if (!pickingColour) {
      return;
    }

    const stopPicking = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPickingColour(null);
      }
    };

    document.addEventListener('keydown', stopPicking);

    return () => document.removeEventListener('keydown', stopPicking);
  }, [pickingColour]);

  useEffect(() => {
    if (!modalOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !isUploading &&
        !statusLoading &&
        !refreshing &&
        !rebooting &&
        !resetting
      ) {
        setPendingReset(false);
        setUploadError(null);
        setUploadState((state) => (state === 'success' ? 'idle' : state));
        setSettingsOpen(false);
        setStatusDialogOpen(false);
        setRefreshDialogOpen(false);
        setRebootDialogOpen(false);
        setFactoryResetDialogOpen(false);
        setLaserDialogOpen(false);
        setLibraryOpen(false);
        setMakingRoom(false);
      }
    };

    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUploading, modalOpen, rebooting, refreshing, resetting, statusLoading]);

  useEffect(() => {
    const canvas = sourceCanvasRef.current;
    if (!canvas) {
      return;
    }

    // On a tap with no laser, Compose shows the whole screen, as it's sent: the
    // square in its middle, the bands above and below it. The square alone is
    // what the library keeps.
    const context = getCanvasContext(canvas);
    const height = noLaser ? SCREEN_HEIGHT : IMAGE_SIZE;
    const frame = (frameImage: ImageBitmap | null) => {
      setImageFrame({
        pixels: context.getImageData(0, noLaser ? BAND_HEIGHT : 0, IMAGE_SIZE, IMAGE_SIZE).data,
        whole: noLaser ? context.getImageData(0, 0, IMAGE_SIZE, SCREEN_HEIGHT).data : null,
        image: frameImage,
      });
      setUploadState('idle');
    };

    if (!image) {
      // Its frame stays, unused (sourceFrame), until a line draws it again.
      if (!drawsBackground) {
        context.clearRect(0, 0, IMAGE_SIZE, height);

        return;
      }

      // The background alone, behind the lines
      paintBackground(context, textBackground, height);
      frame(null);

      return;
    }

    if (kegPick && kegPick.image === image && noLaser) {
      // A keg state uses the whole screen, its board's border round all of it.
      drawKegState(context, kegPick.state, kegPick.line, kegPick.date, SCREEN_HEIGHT);
    } else {
      drawImageInSquare(context, image, zoom, pan, imageBackground, height);
    }

    frame(image);
  }, [drawsBackground, image, imageBackground, kegPick, noLaser, pan, textBackground, zoom]);

  useEffect(() => {
    let stopped = false;

    void loadLineFonts()
      .catch(() => undefined)
      .then(() => {
        if (!stopped) {
          setLineFontsReady(true);
        }
      });

    return () => {
      stopped = true;
    };
  }, []);

  // The lines over the image in Compose, smooth, with a dashed box round the
  // one being edited. On a tap with no laser, Compose shows the whole screen, so
  // lines in the bands above and below the square show there too.
  useEffect(() => {
    const canvas = linesCanvasRef.current;

    if (!canvas) {
      return;
    }

    const context = getCanvasContext(canvas);
    context.clearRect(0, 0, IMAGE_SIZE, canvas.height);

    if (shownLines.length === 0) {
      return;
    }

    context.save();
    // Auto colours from the picture composed for this layout; until it's
    // composed again for a new one, as if light.
    drawTextLines(context, shownLines, noLaser, linesWholeScreen === noLaser ? linesPicture : null);

    const open = openLine === null ? null : layoutLines(context, shownLines, noLaser)[openLine];

    if (open) {
      const { box } = open.place;
      context.setLineDash([5, 4]);
      context.lineWidth = 1.5;
      context.strokeStyle = '#ef2d56';
      context.strokeRect(
        box.left - 3,
        box.top - 3,
        box.right - box.left + 6,
        box.bottom - box.top + 6
      );
    }

    context.restore();
  }, [lineFontsReady, linesPicture, linesWholeScreen, noLaser, openLine, shownLines]);

  // The whole screen: the encoded image, or the tap's own until something is
  // composed, above the strip as the tap would draw it now, so new strip values
  // redraw the preview without encoding again.
  useEffect(() => {
    const previewCanvas = previewCanvasRef.current;

    if (!previewCanvas) {
      return;
    }

    const context = getCanvasContext(previewCanvas);

    if (!previewImage) {
      context.clearRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);

      return;
    }

    // With no laser on purpose there's no strip, as on the tap. Until the tap
    // answers, the strip is left white (two white pixels a byte). The setup help,
    // shown for a test, makes the whole screen a test: one red border round all
    // of it, in place of the strip's own, as on the tap.
    const stripBytes = noLaser
      ? null
      : stripValues
        ? drawStrip({ ...stripValues, test: stripValues.test && !showingHelpPreview })
        : new Uint8Array(STRIP_SIZE).fill(0x11);
    context.putImageData(screenPixels(previewImage, stripBytes, showingHelpPreview), 0, 0);
  }, [noLaser, previewImage, showingHelpPreview, stripValues]);

  // Takes the image away, keeping the lines and the background, which are then
  // the picture (docs/web-app.md, Compose). An image still loading is dropped
  // too.
  const removeImage = () => {
    loadCount.current++;
    setLoadingImage(false);
    setError('');
    setImage((previous) => {
      previous?.close();
      return null;
    });
    setPan(CENTRED);
    setImageSource('');
    setBeerName('');
    setLibraryPick(null);
    setKegPick(null);
    setTypedLine(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Shows a new image from a file, a paste or an address. name goes in the image
  // field and beerName in the Name field; notAnImage is the error when it can't
  // be read as an image. from says when it comes from the library: a beer, by
  // its ID, with its lines, or a keg state. load can instead find a library
  // beer, with its ID, the image field's name, the beer's own and its lines.
  // Any other image keeps the lines written with no image, or in place of
  // another image, starts with none.
  const loadImage = async (
    load: () => Promise<
      Blob | { blob: Blob; libraryId: string; name: string; beerName: string; lines: TextLine[] }
    >,
    name: string,
    beerName: string,
    notAnImage: string,
    from?:
      { libraryId: string; lines: TextLine[] } | { kegState: KegState; line: string; date: Date }
  ) => {
    const thisLoad = ++loadCount.current;
    // The lines were written for this picture, before it had an image.
    const keepLines = image === null;

    setError('');
    setLoadingImage(true);

    try {
      const loaded = await load();
      const blob = loaded instanceof Blob ? loaded : loaded.blob;
      const libraryId =
        loaded instanceof Blob
          ? from && 'libraryId' in from
            ? from.libraryId
            : null
          : loaded.libraryId;
      let bitmap: ImageBitmap;

      try {
        bitmap = await createImageBitmap(blob);
      } catch {
        throw new Error(notAnImage);
      }

      if (thisLoad !== loadCount.current) {
        bitmap.close();
        return;
      }

      // A new image starts at Fit, or at Fill if the last one was at Fill.
      const wasFilled = image !== null && zoom !== FIT_ZOOM && zoom === fillZoom(image);
      setZoom(wasFilled ? fillZoom(bitmap) : FIT_ZOOM);
      setImage((previous) => {
        previous?.close();
        return bitmap;
      });
      setPan(CENTRED);
      setImageSource(loaded instanceof Blob ? name : loaded.name);
      setBeerName(loaded instanceof Blob ? beerName : loaded.beerName);
      setLibraryPick(libraryId ? { id: libraryId, picture: blob, image: bitmap } : null);
      setLineState((state) => {
        if (!(loaded instanceof Blob)) {
          return { lines: linesInOrder(loaded.lines), open: null };
        }

        if (from) {
          return { lines: 'lines' in from ? linesInOrder(from.lines) : [], open: null };
        }

        return keepLines ? state : { lines: [], open: null };
      });
      setKegPick(
        from && 'kegState' in from
          ? { image: bitmap, state: from.kegState, line: from.line, date: from.date }
          : null
      );
    } catch (loadError) {
      if (thisLoad === loadCount.current) {
        setError(loadError instanceof Error ? loadError.message : notAnImage);
      }
    } finally {
      if (thisLoad === loadCount.current) {
        setLoadingImage(false);
      }
    }
  };

  // Compose gets the picture on the tap, to edit, such as choosing the
  // background for a tap with no laser. A keg state, or lines with no image, the
  // page drew are drawn again from how they were drawn, for the layout now
  // (docs/display.md, How the page drew it). A beer is its original from this tap's library when the
  // picture says which and it's there (beerOnScreen). Otherwise it's the tap's
  // six-colour copy (docs/web-app.md, Compose). onlyDrawn leaves Compose empty for a picture the
  // page didn't draw.
  const editTapPicture = async (onlyDrawn = false) => {
    const bytes = tapImage;

    if (!bytes) {
      return;
    }

    const loadBefore = loadCount.current;
    let info: TapImageInfo = { source: null };

    setLoadingImage(true);

    try {
      info = await fetchTapImageInfo();
    } catch {
      // The tap's own copy will do.
    }

    // Something else was loaded meanwhile.
    if (loadCount.current !== loadBefore) {
      return;
    }

    const { source } = info;

    if (source?.kind === 'keg') {
      const date = new Date(source.date);

      setTypedLine(null);
      void loadImage(
        () => kegStatePicture(source.state, source.line, date),
        kegStateName[source.state],
        '',
        "The keg picture couldn't be drawn.",
        { kegState: source.state, line: source.line, date }
      );
      return;
    }

    setLoadingImage(false);

    if (source?.kind === 'text') {
      removeImage();
      setImageBackground(source.background);
      setLineState({ lines: linesInOrder(source.lines), open: null });
      return;
    }

    if (onlyDrawn) {
      return;
    }

    void loadImage(
      async () => {
        let found: { beer: TapBeer; blob: Blob } | null = null;

        try {
          if (info.source?.kind === 'beer') {
            const library = await fetchTapLibrary(thisTap, deviceConfig.deviceId);
            const beer = beerOnScreen(library.beers, info.source);

            if (beer) {
              found = {
                beer,
                blob: await fetchBeerFile(thisTap, deviceConfig.deviceId, beer.id, 'picture'),
              };
            }
          }
        } catch {
          // The tap's own copy will do.
        }

        if (!found) {
          return tapPictureBlob(bytes);
        }

        const { beer, blob } = found;

        // Not the tap's copy when only the beer's lines fail: they're drawn into
        // it, so sent again it would be a new beer with them baked in, and none
        // to change. Said instead, to try again.
        let lines: TextLine[];

        try {
          lines = beer.lines ? await fetchBeerLines(thisTap, deviceConfig.deviceId, beer.id) : [];
        } catch (linesError) {
          throw new Error(
            `The beer's lines of text couldn't be read from the tap: ${linesError instanceof Error ? linesError.message : 'no answer.'} Try "Edit the picture on the tap" again.`,
            { cause: linesError }
          );
        }

        return {
          blob,
          libraryId: beer.id,
          name: 'On the tap, from the library',
          beerName: beer.name ?? '',
          lines,
        };
      },
      'On the tap',
      '',
      "The picture on the tap couldn't be read."
    );
  };

  // The keg state in Compose drawn again with another date, for a keg kicked or
  // cleaned before today, or another line (docs/web-app.md, Keg states).
  const redrawKeg = (changes: { date?: Date; line?: string }) => {
    if (!kegPick) {
      return;
    }

    const { state } = kegPick;
    const line = changes.line ?? kegPick.line;
    const date = changes.date ?? kegPick.date;

    void loadImage(
      () => kegStatePicture(state, line, date),
      kegStateName[state],
      '',
      "The keg picture couldn't be drawn.",
      { kegState: state, line, date }
    );
  };

  // A line other than the one showing. The Library's next keg state of this kind
  // won't take it either.
  const anotherKegLine = () => {
    if (!kegPick) {
      return;
    }

    const line = pickLine(kegLines[kegPick.state], kegPick.line);

    setTypedLine(null);
    rememberLine(kegPick.state, line);
    redrawKeg({ line });
  };

  // A line of your own, drawn as it's typed (docs/web-app.md, Keg states). It
  // isn't added to the list, but goes to the tap in the picture's source, so it
  // comes back.
  const typeKegLine = (text: string) => {
    const line = tidyLine(text);

    setTypedLine(text);

    if (kegPick && !typedLineProblem(text) && line !== kegPick.line) {
      redrawKeg({ line });
    }
  };

  const handleFile = (file: File | undefined) => {
    // Cleared, so choosing the same file again loads it again.
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    if (file) {
      void loadImage(
        () => Promise.resolve(file),
        file.name,
        nameFromFile(file.name),
        'That file could not be read as an image.'
      );
    }
  };

  const loadAddress = (address: string) => {
    setImageSource(address);

    if (!isImageAddress(address)) {
      setError('Paste an image, or an image address starting with https://.');
      return;
    }

    void loadImage(
      () => fetchImage(address),
      address,
      nameFromAddress(address),
      NOT_AN_IMAGE_ADDRESS
    );
  };

  // A pasted or dropped picture or image address. Returns whether there was one.
  const takeImage = (transfer: DataTransfer) => {
    const file = imageFile(transfer);

    if (file) {
      void loadImage(
        () => Promise.resolve(file),
        file.name === 'image.png' ? 'Pasted image' : file.name,
        nameFromFile(file.name),
        'That picture could not be read as an image.'
      );
      return true;
    }

    const address = imageAddress(transfer);

    if (address) {
      loadAddress(address);
      return true;
    }

    return false;
  };

  // Ctrl+V anywhere on the page, outside a text field.
  const pasteOnPage = useEffectEvent((event: ClipboardEvent) => {
    const target = event.target;
    const inField =
      target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

    if (!inField && !modalOpen && event.clipboardData && takeImage(event.clipboardData)) {
      event.preventDefault();
    }
  });

  useEffect(() => {
    const listener = (event: ClipboardEvent) => pasteOnPage(event);
    document.addEventListener('paste', listener);

    return () => document.removeEventListener('paste', listener);
  }, []);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);

    // A file, or an image dragged from another tab, which comes as its address.
    if (!takeImage(event.dataTransfer)) {
      setError('That was not an image. Drop an image file, or an image from another tab.');
    }
  };

  // The line under the pointer, as it's drawn in Compose, or -1, with where
  // each line is.
  const lineUnderPointer = (event: PointerEvent<HTMLDivElement>) => {
    const canvas = linesCanvasRef.current;

    if (!canvas || shownLines.length === 0) {
      return { index: -1, laid: [] };
    }

    const box = canvas.getBoundingClientRect();
    const x = ((event.clientX - box.left) * canvas.width) / box.width;
    const y = ((event.clientY - box.top) * canvas.height) / box.height;
    const laid = layoutLines(getCanvasContext(canvas), shownLines, noLaser);

    return { index: lineAtPoint(laid, x, y), laid };
  };

  // Dragging a line moves it up or down; dragging elsewhere on an image bigger
  // than the square chooses which part of it shows.
  const startPan = (event: PointerEvent<HTMLDivElement>) => {
    if (pickingColour) {
      return;
    }

    const { index, laid } = lineUnderPointer(event);
    const under = index >= 0 ? laid[index] : null;

    if (under) {
      event.currentTarget.setPointerCapture(event.pointerId);
      dragLine.current = {
        index,
        fromY: event.clientY,
        lineY: under.line.y,
        box: under.place.box,
      };
      setOpenLine(index);
      return;
    }

    if (!canPan) {
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    dragFrom.current = { x: event.clientX, y: event.clientY };
  };

  const movePan = (event: PointerEvent<HTMLDivElement>) => {
    const from = dragFrom.current;
    const line = dragLine.current;

    if (line) {
      const scale = IMAGE_SIZE / event.currentTarget.clientWidth;
      const y = draggedLineY(line.lineY, line.box, (event.clientY - line.fromY) * scale, noLaser);

      setTextLines((lines) =>
        lines.map((each, index) => (index === line.index ? { ...each, y } : each))
      );
      return;
    }

    if (!from) {
      // Over a line, the pointer shows it can be dragged up and down.
      if (event.pointerType === 'mouse') {
        setOverLine(lineUnderPointer(event).index >= 0);
      }

      return;
    }

    if (!image) {
      return;
    }

    // The canvas is shown smaller than its 400 pixels, so scale the movement up.
    const scale = IMAGE_SIZE / event.currentTarget.clientWidth;
    const dx = (event.clientX - from.x) * scale;
    const dy = (event.clientY - from.y) * scale;

    dragFrom.current = { x: event.clientX, y: event.clientY };
    setPan((previous) => panBy(image, zoom, previous, dx, dy));
  };

  const endPan = () => {
    if (dragLine.current) {
      settleTextLines();
    }

    dragFrom.current = null;
    dragLine.current = null;
  };

  const pickColourFromImage = (event: MouseEvent<HTMLDivElement>) => {
    const canvas = sourceCanvasRef.current;

    if (!pickingColour || !canvas) {
      return;
    }

    const box = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - box.left) * canvas.width) / box.width);
    const y = Math.floor(((event.clientY - box.top) * canvas.height) / box.height);
    const [red = 0, green = 0, blue = 0] = getCanvasContext(canvas).getImageData(x, y, 1, 1).data;

    const picked = `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`;

    if (pickingColour.for === 'background') {
      setImageBackground({ ...imageBackground, [pickingColour.colour]: picked });
    } else if (openLine !== null) {
      const { part } = pickingColour;

      setTextLines((lines) =>
        lines.map((line, index) =>
          index === openLine ? { ...line, [part]: linePaint(picked) ?? line[part] } : line
        )
      );
    }

    setPickingColour(null);
  };

  // Compose starts again: no image, no lines, and the background as it starts.
  const reset = () => {
    setUploadState('idle');
    setPendingReset(false);
    removeImage();
    setImageBackground(null);
    setLineState({ lines: [], open: null });
  };

  const requestReset = () => {
    if (image || textLines.length > 0) {
      setPendingReset(true);

      return;
    }

    reset();
  };

  // The beer's picture and thumbnail for the library, as it was before the six
  // colours, and its ID, made before it's sent so the picture goes to the tap
  // with it (beerOnScreen), or why they couldn't be made. A beer picked from the
  // library and sent unchanged goes back as its own JPEG, keeping its ID.
  const libraryFiles = async (frame: SourceFrame): Promise<LibraryFiles> => {
    try {
      const unchanged = libraryPick && libraryPick.image === image && zoom === FIT_ZOOM;
      const { picture, thumbnail } = unchanged
        ? { picture: libraryPick.picture, thumbnail: await thumbnailOf(libraryPick.image) }
        : await beerPictures(frame.pixels, IMAGE_SIZE);

      return { picture, thumbnail, id: beerIdOf(new Uint8Array(await picture.arrayBuffer())) };
    } catch (makeError) {
      return {
        problem: makeError instanceof Error ? makeError.message : 'unable to make the picture.',
      };
    }
  };

  const saveToLibrary = async (files: LibraryFiles): Promise<SaveResult> => {
    if ('problem' in files) {
      return { outcome: 'failed', message: files.problem };
    }

    const { picture, thumbnail } = files;
    const name = savedName(beerName);
    // Always sent, so "[]" takes away lines the beer was last shown with.
    const lines = savedLines ?? '[]';
    const result = await saveBeer(thisTapLibrary, picture, thumbnail, name, lines);
    setUnsavedBeer(result.outcome === 'full' ? { picture, thumbnail, name, lines } : null);

    return result;
  };

  // Once beers are removed to make room, saves the one turned away.
  const saveUnsavedBeer = async () => {
    if (unsavedBeer) {
      const result = await saveBeer(
        thisTapLibrary,
        unsavedBeer.picture,
        unsavedBeer.thumbnail,
        unsavedBeer.name,
        unsavedBeer.lines
      );
      setLibrarySave(result);
      setUnsavedBeer(result.outcome === 'full' ? unsavedBeer : null);
    }

    setMakingRoom(false);
  };

  // "Upload to display": the new picture, if there is one, and the laser picked,
  // if there is one, together, so the screen redraws once for both (docs/display.md,
  // A picture and its laser together).
  const send = async () => {
    const picture = binary && sourceFrame ? { binary, frame: sourceFrame } : null;

    if (!picture && !pick) {
      return;
    }

    setUploadState('uploading');
    setError('');
    setUploadError(null);
    setSent(null);

    try {
      let sentLaser: TapLaser | null = null;
      // Pictures with an image also go in this tap's library, to send again
      // later, apart from the keg states. Made first, so a beer goes with its ID.
      const forLibrary = picture && image && !showingKeg ? await libraryFiles(picture.frame) : null;
      const pictureSource: PictureSource | null =
        composedSource ??
        (forLibrary && 'id' in forLibrary ? { kind: 'beer', id: forLibrary.id } : null);

      if (picture) {
        // The dev server's lasers are made up, so its pick isn't sent to a tap.
        const withLaser = pick !== null && !import.meta.env.DEV;
        const query = new URLSearchParams(withLaser ? pickQuery(pick) : undefined);
        const source = pictureSource && sourceText(pictureSource);

        if (source) {
          query.set('source', source);
        }

        const uploadBytes = new Uint8Array(picture.binary);
        const response = await fetch(
          query.toString() ? `${IMAGE_UPLOAD_URL}?${query}` : IMAGE_UPLOAD_URL,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
            },
            body: new Blob([uploadBytes.buffer], { type: 'application/octet-stream' }),
          }
        );
        const responseBody = await response.text();
        let result: unknown;

        try {
          result = JSON.parse(responseBody);
        } catch {
          throw new Error('The display returned an invalid response.');
        }

        if (!isApiResult(result)) {
          throw new Error('The display returned an invalid response.');
        }

        if (!response.ok || !result.success) {
          throw new Error(result.message || `Upload failed with status ${response.status}.`);
        }

        // The tap keeps the bytes as sent, so they're now the picture on the tap.
        setTapImage(uploadBytes);
        sentLaser = withLaser ? readTapLaser(result as unknown as Record<string, unknown>) : null;
      }

      // The laser alone, or after the picture where it wasn't taken with it: on
      // the dev server, or from older firmware
      if (pick && !sentLaser) {
        sentLaser = await chooseLaser(pick.address, pick.mode);
      }

      if (sentLaser) {
        setKnownTapLaser({ laser: sentLaser, at: Date.now() });
        setPickedLaser(null);

        if (pick) {
          setSentPick({ pick, at: Date.now() });
        }

        // The tap ends any test when its laser changes, so the countdown goes too.
        if (testEnd !== null) {
          setTestRequest({ kind: 'live', at: Date.now() });
        }
      }

      // The strip changes with the laser, so the preview asks straight away, and
      // again a second later, by when the tap has worked out its new values.
      refreshStrip();
      window.setTimeout(refreshStrip, 1000);
      setSent({ picture: picture !== null, laser: sentLaser, before: tapLaser ?? null });

      setLibrarySave(forLibrary ? await saveToLibrary(forLibrary) : null);
      setUploadState('success');
    } catch (uploadFailure) {
      setUploadState('error');
      const message =
        uploadFailure instanceof Error ? uploadFailure.message : 'Unable to send to the display.';

      setUploadError(
        message === 'Failed to fetch'
          ? `The display service at ${deviceConfig.uploadHost} could not be reached. It may not be available yet.`
          : message
      );
    }
  };

  const openFactoryResetDialog = () => {
    setSettingsOpen(false);
    setClearLog(false);
    setClearBeers(false);
    setFactoryResetResult(null);
    setFactoryResetDialogOpen(true);
  };

  const toggleDeveloperMode = () => {
    setDeveloperMode(!developerMode);
    saveDeveloperMode(!developerMode);
    setTestError('');
  };

  // "Show on device" and "Back to live". The tap's answers may take a redraw to
  // show the request, so the request counts until they do (see testEndsAt).
  const sendTest = async (kind: TestRequest['kind']) => {
    setSendingTest(kind);
    setTestError('');

    try {
      // The tap tests what the preview shows, with a laser picked and not sent yet
      // in place of its own. No laser has no strip to test, so the setup help
      // shows alone.
      await (kind === 'live'
        ? showLiveValues()
        : noLaser && setupHelpScreen
          ? showSetupHelpTest(setupHelpScreen, pick)
          : showTestValues(test.strip, setupHelpScreen, testInputs.noReading, pick));
      setTestRequest({
        kind,
        at: Date.now(),
        setupHelp: kind === 'show' ? setupHelpScreen : null,
      });
      refreshStrip();
    } catch (sendError) {
      const action = kind === 'show' ? 'shown' : 'stopped';
      setTestError(
        `The test values weren't ${action}: ${
          sendError instanceof Error ? sendError.message : 'the device did not answer.'
        }`
      );
    } finally {
      setSendingTest(null);
    }
  };

  const downloadLog = () => {
    setSettingsOpen(false);

    // The device names the file in its response.
    const link = document.createElement('a');
    link.href = '/log';
    link.download = '';
    link.click();
  };

  const loadDeviceStatus = async () => {
    setStatusLoading(true);
    setStatus(null);
    setStatusError(null);

    try {
      const response = await fetch('/status', { cache: 'no-store' });
      const responseBody = await response.text();

      if (!responseBody) {
        throw new Error('The device closed the connection without returning a response.');
      }

      let result: unknown;

      try {
        result = JSON.parse(responseBody);
      } catch {
        throw new Error('The device returned an invalid response.');
      }

      if (!response.ok || !isDeviceStatus(result)) {
        throw new Error('The device returned an invalid response.');
      }

      setStatus(result);
    } catch (statusFailure) {
      setStatusError(
        statusFailure instanceof Error ? statusFailure.message : 'Unable to load device status.'
      );
    } finally {
      setStatusLoading(false);
    }
  };

  const openStatusDialog = () => {
    setSettingsOpen(false);
    setStatusDialogOpen(true);
    void loadDeviceStatus();
  };

  const openRefreshDialog = () => {
    setSettingsOpen(false);
    setRefreshResult(null);
    setRefreshDialogOpen(true);
  };

  const openRebootDialog = () => {
    setSettingsOpen(false);
    setRebootResult(null);
    setRebootDialogOpen(true);
  };

  const returnToSettings = () => {
    setStatusDialogOpen(false);
    setRefreshDialogOpen(false);
    setRebootDialogOpen(false);
    setFactoryResetDialogOpen(false);
    setSettingsOpen(true);
  };

  const refreshDisplay = async () => {
    setRefreshing(true);
    setRefreshResult(null);

    try {
      const response = await fetch('/refresh', { method: 'POST' });
      const responseBody = await response.text();

      if (!responseBody) {
        throw new Error('The device closed the connection without returning a response.');
      }

      let result: unknown;

      try {
        result = JSON.parse(responseBody);
      } catch {
        throw new Error('The device returned an invalid response.');
      }

      if (!isApiResult(result)) {
        throw new Error('The device returned an invalid response.');
      }

      setRefreshResult(result);
    } catch (refreshError) {
      setRefreshResult({
        success: false,
        message:
          refreshError instanceof Error ? refreshError.message : 'Unable to refresh the display.',
      });
    } finally {
      setRefreshing(false);
    }
  };

  const rebootDevice = async () => {
    setRebooting(true);
    setRebootResult(null);

    try {
      const response = await fetch('/reboot', { method: 'POST' });
      const responseBody = await response.text();

      if (!responseBody) {
        throw new Error('The device closed the connection without returning a response.');
      }

      let result: unknown;

      try {
        result = JSON.parse(responseBody);
      } catch {
        throw new Error('The device returned an invalid response.');
      }

      if (!isApiResult(result)) {
        throw new Error('The device returned an invalid response.');
      }

      setRebootResult(result);
    } catch (rebootError) {
      setRebootResult({
        success: false,
        message:
          rebootError instanceof Error ? rebootError.message : 'Unable to reboot the device.',
      });
    } finally {
      setRebooting(false);
    }
  };

  const factoryReset = async () => {
    setResetting(true);
    setFactoryResetResult(null);

    try {
      const response = await fetch('/factory-reset', {
        method: 'POST',
        body: new URLSearchParams({
          clearLog: clearLog ? '1' : '0',
          clearLibrary: clearBeers ? '1' : '0',
        }),
      });
      const responseBody = await response.text();

      if (!responseBody) {
        throw new Error('The device closed the connection without returning a response.');
      }

      let result: unknown;

      try {
        result = JSON.parse(responseBody);
      } catch {
        throw new Error('The device returned an invalid response.');
      }

      if (!isApiResult(result)) {
        throw new Error('The device returned an invalid response.');
      }

      setFactoryResetResult(result);
    } catch (resetError) {
      setFactoryResetResult({
        success: false,
        message:
          resetError instanceof Error ? resetError.message : 'Unable to factory reset the device.',
      });
    } finally {
      setResetting(false);
    }
  };

  return (
    <main className="app-shell">
      <header className="app-header">
        <p className="eyebrow">{deviceConfig.brandName}</p>
        <div className="settings-menu">
          <button
            className="settings-button"
            type="button"
            aria-label="Device settings"
            aria-expanded={settingsOpen}
            aria-haspopup="dialog"
            aria-controls="settings-modal"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="app-title">
          <h1>Keg Display Studio</h1>
          <TapSwitcher
            deviceName={deviceConfig.deviceName}
            deviceId={deviceConfig.deviceId}
            taps={deviceConfig.taps}
          />
        </div>
        <div className="display-spec">
          <span className="status-dot" />
          400 × 600 Spectra 6
        </div>
      </header>

      <section className="workspace">
        <article className="panel source-panel">
          <div className="panel-heading">
            <div className="compose-heading">
              <h2>Compose</h2>
              <button
                className="reset-button"
                type="button"
                aria-label="Reset Compose"
                title="Reset Compose"
                onClick={requestReset}
              >
                <Trash2 aria-hidden="true" size={15} strokeWidth={1.8} />
              </button>
            </div>
          </div>

          {/* Kept in sight while the controls below scroll (docs/web-app.md,
              Compose). */}
          <div className="stage-pin">
            <div
              className={`canvas-stage image-stage ${noLaser ? 'is-whole-screen' : ''} ${sourceFrame ? 'has-image' : ''} ${isDragging ? 'is-dragging' : ''} ${canPan && !pickingColour ? 'can-pan' : ''} ${pickingColour ? 'can-pick' : ''} ${shownLines.length > 0 && !pickingColour ? 'has-lines' : ''} ${overLine && !pickingColour ? 'over-line' : ''}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onPointerDown={startPan}
              onPointerMove={movePan}
              onPointerUp={endPan}
              onPointerCancel={endPan}
              onClick={pickColourFromImage}
            >
              <canvas
                ref={sourceCanvasRef}
                width={IMAGE_SIZE}
                height={noLaser ? SCREEN_HEIGHT : IMAGE_SIZE}
              />
              <canvas
                ref={linesCanvasRef}
                className="lines-overlay"
                width={IMAGE_SIZE}
                height={noLaser ? SCREEN_HEIGHT : IMAGE_SIZE}
                aria-hidden="true"
              />
              {!image && textLines.length === 0 && (
                <label className="canvas-placeholder upload-placeholder" htmlFor="image-file">
                  <span>+</span>
                  <p>Click, drag or paste an image here, or add a line of text below</p>
                </label>
              )}
              {!image && textLines.length === 0 && tapImage && !loadingImage && (
                <button
                  className="library-button tap-picture-button"
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    void editTapPicture();
                  }}
                >
                  <ImageUp size={16} aria-hidden="true" />
                  Edit the picture on the tap
                </button>
              )}
            </div>
          </div>

          <div className="source-controls">
            <input
              ref={fileInputRef}
              id="image-file"
              className="visually-hidden"
              type="file"
              accept="image/*"
              onChange={(event) => handleFile(event.target.files?.[0])}
            />
            <div className="file-picker" aria-busy={loadingImage}>
              <input
                type="text"
                inputMode="url"
                aria-label="Image address"
                placeholder="Paste an image or its address"
                value={imageSource}
                onChange={(event) => setImageSource(event.target.value)}
                onFocus={(event) => event.target.select()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    loadAddress(imageSource.trim());
                  }
                }}
                onPaste={(event) => {
                  if (takeImage(event.clipboardData)) {
                    event.preventDefault();
                  }
                }}
              />
              <label className="browse-button" htmlFor="image-file">
                Browse
              </label>
              <button
                className="library-button"
                type="button"
                aria-haspopup="dialog"
                title="Pick a beer sent before, from any tap"
                onClick={() => setLibraryOpen(true)}
              >
                <Library size={16} aria-hidden="true" />
                Library
              </button>
              {image && (
                <button
                  className="library-button remove-image-button"
                  type="button"
                  aria-label="Remove the image"
                  title="Remove the image, keeping the lines of text"
                  onClick={removeImage}
                >
                  <ImageOff size={16} aria-hidden="true" />
                </button>
              )}
            </div>
            {image && !showingKeg && (
              <div className="fit-row">
                <label className="text-field beer-name-field">
                  <span>Name</span>
                  <input
                    type="text"
                    value={beerName}
                    maxLength={MAX_NAME_LENGTH}
                    placeholder="To ask for it from the library"
                    spellCheck
                    onChange={(event) => setBeerName(event.target.value)}
                  />
                </label>
              </div>
            )}
            {image && !showingKeg && nameProblem(tidyName(beerName)) && (
              <p className="message error-message" role="alert">
                {nameProblem(tidyName(beerName))}
              </p>
            )}
            {loadingImage && !showingKeg && <p className="fit-hint">Loading the image…</p>}
            {showingKeg && (
              <div className="keg-controls">
                {/* In the order the board shows them: the line, then the date */}
                <div className="fit-row keg-row">
                  <label className="text-field keg-line-field">
                    <span>Line</span>
                    <span className="keg-line-input">
                      <input
                        type="text"
                        value={typedLine ?? kegPick.line}
                        maxLength={MAX_LINE_LENGTH}
                        spellCheck
                        onChange={(event) => typeKegLine(event.target.value)}
                      />
                      <span
                        className={`keg-line-count ${
                          lineLength(typedLine ?? kegPick.line) >= MAX_LINE_LENGTH ? 'is-full' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {lineLength(typedLine ?? kegPick.line)}/{MAX_LINE_LENGTH}
                      </span>
                    </span>
                  </label>
                  <button
                    className="library-button"
                    type="button"
                    disabled={kegLines[kegPick.state].length < 2}
                    onClick={anotherKegLine}
                  >
                    <Shuffle size={16} aria-hidden="true" />
                    Another line
                  </button>
                </div>
                {typedLine !== null && typedLineProblem(typedLine) && (
                  <p className="message error-message" role="alert">
                    {typedLineProblem(typedLine)}
                  </p>
                )}
                <div className="fit-row keg-row">
                  <label className="text-field keg-date-field">
                    <span>{kegDateWord(kegPick.state)}</span>
                    <input
                      type="date"
                      value={dateFieldValue(kegPick.date)}
                      max={dateFieldValue(new Date())}
                      onChange={(event) => {
                        const date = kegDate(event.target.value);

                        if (date) {
                          redrawKeg({ date });
                        }
                      }}
                    />
                  </label>
                  <div className="mode-switch" aria-label="Quick dates">
                    <button
                      className={
                        dateFieldValue(kegPick.date) === dateFieldValue(yesterday()) ? 'active' : ''
                      }
                      type="button"
                      onClick={() => redrawKeg({ date: yesterday() })}
                    >
                      Yesterday
                    </button>
                    <button
                      className={
                        dateFieldValue(kegPick.date) === dateFieldValue(new Date()) ? 'active' : ''
                      }
                      type="button"
                      onClick={() => redrawKeg({ date: new Date() })}
                    >
                      Today
                    </button>
                  </div>
                </div>
              </div>
            )}
            {image && !showingKeg && (
              <div className="fit-row">
                <div className="mode-switch" aria-label="How the image fills the square">
                  {/* The window's width or height, picked from a dropdown to keep
                          the row short. It reads "Frame" until one is picked, then
                          "Frame: W" or "Frame: H", while the menu says Width and
                          Height: the label is drawn here, with the dropdown over it,
                          unseen, so a click or tap still opens its menu. */}
                  <span
                    className={`window-pick ${windowSide ? 'active' : ''}`}
                    title={
                      windowSide === 'height'
                        ? "As tall as the case's window"
                        : windowSide === 'width'
                          ? "As wide as the case's window"
                          : "As wide or as tall as the case's window"
                    }
                  >
                    {/* The widest label is there unseen too, so picking one
                            doesn't move the buttons beside it. */}
                    <span className="window-label" aria-hidden="true">
                      <span>
                        {windowSide === 'width'
                          ? 'Frame: W'
                          : windowSide === 'height'
                            ? 'Frame: H'
                            : 'Frame'}
                      </span>
                      <span>Frame: W</span>
                    </span>
                    <ChevronDown aria-hidden="true" size={14} strokeWidth={2.2} />
                    <select
                      aria-label="Fit the case's window"
                      value={windowSide ?? ''}
                      onChange={(event) => {
                        const side = event.target.value;
                        if (side === 'width' || side === 'height') {
                          setZoom(windowZoom(image, visible, side));
                        }
                      }}
                    >
                      <option value="" disabled hidden>
                        Frame
                      </option>
                      <option value="height">Height</option>
                      <option value="width">Width</option>
                    </select>
                  </span>
                  <button
                    className={zoom === FIT_ZOOM ? 'active' : ''}
                    type="button"
                    onClick={() => setZoom(FIT_ZOOM)}
                  >
                    Fit
                  </button>
                  <button
                    className={zoom === fillZoom(image) ? 'active' : ''}
                    type="button"
                    onClick={() => setZoom(fillZoom(image))}
                  >
                    Fill
                  </button>
                </div>
                <label className="text-field zoom-field">
                  <span>Zoom</span>
                  <input
                    type="range"
                    min={slider?.min}
                    max={slider?.max}
                    step={slider?.step}
                    value={Math.log(zoom)}
                    list="zoom-marks"
                    onChange={(event) =>
                      setZoom(zoomFromSlider(image, Number(event.target.value), visible))
                    }
                  />
                  <datalist id="zoom-marks">
                    <option value={0} />
                    <option value={slider?.fill} />
                  </datalist>
                </label>
              </div>
            )}
            {showBackground && (
              <BackgroundPicker
                value={image ? imageBackground : textBackground}
                onChange={setImageBackground}
                forImage={image !== null}
                picking={pickingColour?.for === 'background' ? pickingColour.colour : null}
                onPick={(colour) => setPickingColour(colour && { for: 'background', colour })}
              />
            )}
            {canPan && !pickingColour && (
              <p className="fit-hint">Drag the image to choose what shows.</p>
            )}
            {!showingKeg && (
              <TextLinesPanel
                lines={textLines}
                onChange={setTextLines}
                open={openLine}
                onOpen={setOpenLine}
                tooMuch={savedLines === null || sourceTooLong}
                wholeScreen={noLaser}
                onlyText={image === null}
                onSettle={settleTextLines}
                picking={pickingColour?.for === 'line' ? pickingColour.part : null}
                onPick={(part) => setPickingColour(part && { for: 'line', part })}
              />
            )}
            {(error || encoded.error) && (
              <p className="message error-message">{error || encoded.error}</p>
            )}
          </div>
        </article>

        <article className="panel preview-panel">
          <div className="panel-heading">
            <div>
              <h2>Preview</h2>
              <button
                className={`reset-button frame-button ${showFrame ? 'active' : ''}`}
                type="button"
                aria-pressed={showFrame}
                aria-label="Show what the case's frame covers"
                title={showFrame ? "Hide the case's frame" : "Show what the case's frame covers"}
                onClick={() => {
                  setShowFrame(!showFrame);
                  saveShowFrame(!showFrame);
                }}
              >
                <Frame aria-hidden="true" size={15} strokeWidth={1.8} />
              </button>
            </div>
            <span className={`preview-state ${binary && !composedOnTap ? 'ready' : ''}`}>
              {setupHelpShown?.bytes
                ? 'Setup help'
                : binary
                  ? composedOnTap
                    ? 'On the tap'
                    : 'Ready'
                  : tapImage
                    ? 'On the tap'
                    : 'Waiting'}
            </span>
          </div>

          <div className="stage-pin preview-pin">
            <div className={`canvas-stage preview-stage ${previewImage ? 'has-image' : ''}`}>
              <canvas ref={previewCanvasRef} width={SCREEN_WIDTH} height={SCREEN_HEIGHT} />
              {previewImage && showFrame && (
                // What the case's frame covers, once each tap's fit has centred its
                // screen in the window, so a picture can be framed to suit
                <div
                  className="preview-frame"
                  aria-hidden="true"
                  style={
                    {
                      '--hidden-x': `${(HIDDEN_X / SCREEN_WIDTH) * 100}%`,
                      '--hidden-y': `${(HIDDEN_Y / SCREEN_HEIGHT) * 100}%`,
                    } as CSSProperties
                  }
                >
                  <div className="preview-hatch" />
                  <div className="preview-window" />
                </div>
              )}
              {!previewImage && (
                <div className="canvas-placeholder preview-placeholder">
                  <span className="pixel-mark" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                    <span />
                    <span />
                  </span>
                  <p>Your six-colour preview appears here</p>
                </div>
              )}
            </div>
          </div>

          <div className="upload-row">
            <div>
              <span className="upload-label">Binary output</span>
              <strong>
                {binary ? `${binary.byteLength.toLocaleString()} bytes` : 'Not generated'}
              </strong>
            </div>
            <button
              className={`laser-button ${pick ? 'is-picked' : ''}`}
              type="button"
              aria-haspopup="dialog"
              onClick={() => setLaserDialogOpen(true)}
            >
              <span className="upload-label">{pick ? 'Laser · not sent yet' : 'Laser'}</span>
              <strong>
                {chosenLaser ? (
                  <>
                    <LaserDots number={chosenLaser.number} />
                    {formatChosenLaser(chosenLaser)}
                  </>
                ) : noLaser ? (
                  'No laser'
                ) : chosenLaser === null ? (
                  'Choose a laser'
                ) : tapLaserFailed ? (
                  'Not available'
                ) : (
                  'Checking…'
                )}
              </strong>
            </button>
            <button
              className="upload-button"
              type="button"
              disabled={
                (!binary && !pick) ||
                uploadState === 'uploading' ||
                savedLines === null ||
                sourceTooLong
              }
              onClick={() => void send()}
            >
              {uploadState === 'uploading' ? 'Uploading…' : 'Upload to display'}
            </button>
          </div>

          {(developerMode || testEnd !== null) && (
            <TestValuesPanel
              developerMode={developerMode}
              inputs={testInputs}
              onInputsChange={setTestInputs}
              errors={test.errors}
              endsAt={testEnd}
              showingSetupHelp={showsSetupHelp(strip, testRequest)}
              noLaser={noLaser}
              laserPicked={pick !== null}
              setupHelpError={setupHelpShown?.error ?? ''}
              sending={sendingTest}
              sendError={testError}
              onShow={() => void sendTest('show')}
              onLive={() => void sendTest('live')}
              onEnd={refreshStrip}
            />
          )}
        </article>
      </section>

      {appModalOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isUploading) {
              setPendingReset(false);
              setUploadError(null);
              setUploadState((state) => (state === 'success' ? 'idle' : state));
            }
          }}
        >
          <div
            className="app-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            aria-describedby="modal-description"
            aria-busy={isUploading}
          >
            <div
              className={`modal-icon ${uploadError ? 'error-modal-icon' : ''} ${isUploading ? 'uploading-modal-icon' : ''} ${uploadSucceeded ? 'success-modal-icon' : ''}`}
              aria-hidden="true"
            >
              {isUploading ? (
                <LoaderCircle className="upload-spinner" size={22} strokeWidth={1.8} />
              ) : uploadSucceeded ? (
                <CheckCircle2 size={22} strokeWidth={1.8} />
              ) : uploadError ? (
                <CircleAlert size={22} strokeWidth={1.8} />
              ) : (
                <Trash2 size={22} strokeWidth={1.8} />
              )}
            </div>
            <h2 id="modal-title">
              {isUploading
                ? 'Uploading to display'
                : uploadSucceeded
                  ? 'Upload complete'
                  : uploadError
                    ? 'Upload failed'
                    : 'Reset Compose?'}
            </h2>
            <p id="modal-description">
              {isUploading
                ? `Sending ${binary ? 'the display image' : 'the laser'} to ${deviceConfig.uploadHost}. This may take a moment.`
                : uploadSucceeded
                  ? sentMessage(sent, librarySave)
                  : (uploadError ??
                    'This removes the image, the lines of text and the background picked, and their preview.')}
            </p>
            {!isUploading && (
              <div className="modal-actions">
                {uploadSucceeded ? (
                  <>
                    {librarySave?.outcome === 'full' && unsavedBeer && (
                      <button
                        className="modal-button"
                        type="button"
                        onClick={() => setMakingRoom(true)}
                      >
                        Make room…
                      </button>
                    )}
                    <button
                      className="modal-button primary-modal-button"
                      type="button"
                      autoFocus
                      onClick={() => setUploadState('idle')}
                    >
                      Close
                    </button>
                  </>
                ) : uploadError ? (
                  <>
                    <button
                      className="modal-button"
                      type="button"
                      onClick={() => setUploadError(null)}
                    >
                      Close
                    </button>
                    <button
                      className="modal-button primary-modal-button"
                      type="button"
                      autoFocus
                      onClick={() => void send()}
                    >
                      Retry
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="modal-button"
                      type="button"
                      autoFocus
                      onClick={() => setPendingReset(false)}
                    >
                      Cancel
                    </button>
                    <button
                      className="modal-button destructive-button"
                      type="button"
                      onClick={reset}
                    >
                      Reset
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {makingRoom && (
        <LibraryDialog
          onClose={() => setMakingRoom(false)}
          onPick={() => {}}
          onMadeRoom={saveUnsavedBeer}
        />
      )}

      {libraryOpen && (
        <LibraryDialog
          onClose={() => setLibraryOpen(false)}
          onPick={({ id, picture, name, lines }) => {
            setLibraryOpen(false);
            void loadImage(
              () => Promise.resolve(picture),
              'From the library',
              name ?? '',
              "That beer's picture couldn't be read.",
              { libraryId: id, lines }
            );
          }}
          onPickKegState={({ state, line, date, picture }) => {
            setLibraryOpen(false);
            setTypedLine(null);
            void loadImage(
              () => Promise.resolve(picture),
              kegStateName[state],
              '',
              "The keg picture couldn't be drawn.",
              { kegState: state, line, date }
            );
          }}
        />
      )}

      {laserDialogOpen && (
        <LaserDialog
          start={pick}
          onClose={() => setLaserDialogOpen(false)}
          onPick={(next) => {
            // Nothing to send when it's what the tap has.
            const changed = !(tapLaser && tapHasPick(next, tapLaser));
            setPickedLaser(changed ? next : null);

            // With nothing composed, the preview shows the tap's picture as it
            // is. For no laser, Compose takes it, so the bands' background can be
            // chosen. For a laser after none, a keg state or text the page drew
            // is drawn again for the square (docs/display.md, How the page drew
            // it); a beer's middle square is the beer, so it stays as it is.
            if (changed && !binary) {
              if (next.address === NO_LASER) {
                void editTapPicture();
              } else if (noLaser) {
                void editTapPicture(true);
              }
            }
          }}
        />
      )}

      {settingsOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSettingsOpen(false);
            }
          }}
        >
          <div
            id="settings-modal"
            className="app-modal settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-modal-title"
          >
            <div className="modal-icon settings-modal-icon" aria-hidden="true">
              <Settings size={22} strokeWidth={1.8} />
            </div>
            <h2 id="settings-modal-title">Device settings</h2>
            <div className="settings-list">
              <button type="button" autoFocus onClick={openStatusDialog}>
                <Activity size={19} aria-hidden="true" />
                <span>
                  <strong>Device status</strong>
                  <small>View network, laser, image, and uptime information</small>
                </span>
              </button>
              <button type="button" onClick={openRefreshDialog}>
                <RefreshCw size={19} aria-hidden="true" />
                <span>
                  <strong>Force refresh</strong>
                  <small>Refresh the display using the currently saved image</small>
                </span>
              </button>
              <button type="button" onClick={downloadLog}>
                <Download size={19} aria-hidden="true" />
                <span>
                  <strong>Download log</strong>
                  <small>Save the device's event log as a CSV file</small>
                </span>
              </button>
              <button type="button" onClick={openRebootDialog}>
                <Power size={19} aria-hidden="true" />
                <span>
                  <strong>Reboot device</strong>
                  <small>Restart the device without changing its settings</small>
                </span>
              </button>
              <button type="button" onClick={openFactoryResetDialog}>
                <RotateCcw size={19} aria-hidden="true" />
                <span>
                  <strong>Factory reset</strong>
                  <small>Clear the WiFi, laser, and screen image, then return to setup mode</small>
                </span>
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={developerMode}
                onClick={toggleDeveloperMode}
              >
                <FlaskConical size={19} aria-hidden="true" />
                <span>
                  <strong>Developer mode</strong>
                  <small>Try made-up values in the strip, and show them on the device</small>
                </span>
                <span className="settings-switch" aria-hidden="true" />
              </button>
            </div>
            <div className="modal-actions">
              <button className="modal-button" type="button" onClick={() => setSettingsOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {statusDialogOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !statusLoading) {
              returnToSettings();
            }
          }}
        >
          <div
            className="app-modal status-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="status-modal-title"
            aria-busy={statusLoading}
          >
            <div className="modal-icon settings-modal-icon" aria-hidden="true">
              {statusLoading ? (
                <LoaderCircle className="upload-spinner" size={22} strokeWidth={1.8} />
              ) : statusError ? (
                <CircleAlert size={22} strokeWidth={1.8} />
              ) : (
                <Activity size={22} strokeWidth={1.8} />
              )}
            </div>
            <h2 id="status-modal-title">Device status</h2>
            {statusLoading ? (
              <p>Loading current device information.</p>
            ) : statusError ? (
              <p>{statusError}</p>
            ) : status ? (
              <dl className="status-list">
                <div>
                  <dt>Hostname</dt>
                  <dd>{status.hostname}</dd>
                </div>
                <div>
                  <dt>IP address</dt>
                  <dd>{status.ip}</dd>
                </div>
                <div>
                  <dt>WiFi network</dt>
                  <dd>{status.wifi.ssid}</dd>
                </div>
                <div>
                  <dt>Signal strength</dt>
                  <dd>{status.wifi.rssi} dBm</dd>
                </div>
                <div>
                  <dt>Image updated</dt>
                  <dd>{formatImageUpdated(status.image.updated)}</dd>
                </div>
                <div>
                  <dt>Image size</dt>
                  <dd>{status.image.size.toLocaleString()} bytes</dd>
                </div>
                {status.library && (
                  <div>
                    <dt>Beer library</dt>
                    <dd>
                      {status.library.count} of {status.library.capacity} beers
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Uptime</dt>
                  <dd>{formatUptime(status.uptime)}</dd>
                </div>
                {status.firmware && (
                  <div>
                    <dt>Firmware</dt>
                    <dd>{status.firmware}</dd>
                  </div>
                )}
                {status.gitCommit && (
                  <div>
                    <dt>Git commit</dt>
                    <dd>
                      {status.gitCommit}
                      {status.gitDirty && ' (modified)'}
                    </dd>
                  </div>
                )}
                {status.memory && (
                  <div>
                    <dt>Free memory</dt>
                    <dd>
                      {Math.floor(status.memory.free / 1024)} KB (lowest{' '}
                      {Math.floor(status.memory.lowest / 1024)} KB)
                    </dd>
                  </div>
                )}
                {status.laser !== undefined && (
                  <div>
                    <dt>This tap's laser</dt>
                    <dd>{formatChosenLaser(status.laser, status.noLaser)}</dd>
                  </div>
                )}
                {status.lasers?.length === 0 && (
                  <div>
                    <dt>Lasers heard</dt>
                    <dd>None yet</dd>
                  </div>
                )}
                {[...(status.lasers ?? [])].sort(byLaserNumber).map((laser) => (
                  <div key={laser.address}>
                    <dt>
                      {laserName(laser)}
                      {laser.address === status.laser?.address && ' (this tap)'}
                    </dt>
                    <dd>{formatLaser(laser)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {!statusLoading && (
              <div className="modal-actions">
                {statusError && (
                  <button
                    className="modal-button"
                    type="button"
                    onClick={() => void loadDeviceStatus()}
                  >
                    Retry
                  </button>
                )}
                <button
                  className="modal-button primary-modal-button"
                  type="button"
                  autoFocus
                  onClick={returnToSettings}
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {refreshDialogOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !refreshing) {
              setRefreshDialogOpen(false);
            }
          }}
        >
          <div
            className="app-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="refresh-modal-title"
            aria-describedby="refresh-modal-description"
            aria-busy={refreshing}
          >
            <div
              className={`modal-icon ${refreshResult?.success ? 'success-modal-icon' : refreshResult ? 'error-modal-icon' : 'settings-modal-icon'}`}
              aria-hidden="true"
            >
              {refreshing ? (
                <LoaderCircle className="upload-spinner" size={22} strokeWidth={1.8} />
              ) : refreshResult?.success ? (
                <CheckCircle2 size={22} strokeWidth={1.8} />
              ) : refreshResult ? (
                <CircleAlert size={22} strokeWidth={1.8} />
              ) : (
                <RefreshCw size={22} strokeWidth={1.8} />
              )}
            </div>
            <h2 id="refresh-modal-title">
              {refreshing
                ? 'Requesting display refresh'
                : refreshResult?.success
                  ? 'Display refresh requested'
                  : refreshResult
                    ? 'Unable to refresh display'
                    : 'Are you sure you want to refresh display?'}
            </h2>
            <p id="refresh-modal-description">
              {refreshResult?.message ??
                (refreshing
                  ? 'Asking the device to refresh its display.'
                  : 'This forces the display to redraw the currently saved image.')}
            </p>
            {!refreshing && (
              <div className="modal-actions">
                {refreshResult ? (
                  <button
                    className="modal-button primary-modal-button"
                    type="button"
                    autoFocus
                    onClick={() => setRefreshDialogOpen(false)}
                  >
                    Close
                  </button>
                ) : (
                  <>
                    <button
                      className="modal-button"
                      type="button"
                      autoFocus
                      onClick={returnToSettings}
                    >
                      Cancel
                    </button>
                    <button
                      className="modal-button primary-modal-button"
                      type="button"
                      onClick={() => void refreshDisplay()}
                    >
                      Refresh display
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {rebootDialogOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !rebooting) {
              setRebootDialogOpen(false);
            }
          }}
        >
          <div
            className="app-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reboot-modal-title"
            aria-describedby="reboot-modal-description"
            aria-busy={rebooting}
          >
            <div
              className={`modal-icon ${rebootResult?.success ? 'success-modal-icon' : rebootResult ? 'error-modal-icon' : 'settings-modal-icon'}`}
              aria-hidden="true"
            >
              {rebooting ? (
                <LoaderCircle className="upload-spinner" size={22} strokeWidth={1.8} />
              ) : rebootResult?.success ? (
                <CheckCircle2 size={22} strokeWidth={1.8} />
              ) : rebootResult ? (
                <CircleAlert size={22} strokeWidth={1.8} />
              ) : (
                <Power size={22} strokeWidth={1.8} />
              )}
            </div>
            <h2 id="reboot-modal-title">
              {rebooting
                ? 'Requesting device reboot'
                : rebootResult?.success
                  ? 'Device reboot requested'
                  : rebootResult
                    ? 'Unable to reboot device'
                    : 'Reboot device?'}
            </h2>
            <p id="reboot-modal-description">
              {rebootResult?.message ??
                (rebooting
                  ? 'Asking the device to restart.'
                  : 'The display service will be briefly unavailable while the device restarts.')}
            </p>
            {!rebooting && (
              <div className="modal-actions">
                {rebootResult ? (
                  <button
                    className="modal-button primary-modal-button"
                    type="button"
                    autoFocus
                    onClick={() => setRebootDialogOpen(false)}
                  >
                    Close
                  </button>
                ) : (
                  <>
                    <button
                      className="modal-button"
                      type="button"
                      autoFocus
                      onClick={returnToSettings}
                    >
                      Cancel
                    </button>
                    <button
                      className="modal-button primary-modal-button"
                      type="button"
                      onClick={() => void rebootDevice()}
                    >
                      Reboot device
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {factoryResetDialogOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !resetting) {
              setFactoryResetDialogOpen(false);
            }
          }}
        >
          <div
            className="app-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="factory-reset-modal-title"
            aria-describedby="factory-reset-modal-description"
            aria-busy={resetting}
          >
            <div
              className={`modal-icon factory-reset-modal-icon ${factoryResetResult?.success ? 'success-modal-icon' : ''}`}
              aria-hidden="true"
            >
              {resetting ? (
                <LoaderCircle className="upload-spinner" size={22} strokeWidth={1.8} />
              ) : factoryResetResult?.success ? (
                <CheckCircle2 size={22} strokeWidth={1.8} />
              ) : factoryResetResult ? (
                <CircleAlert size={22} strokeWidth={1.8} />
              ) : (
                <RotateCcw size={22} strokeWidth={1.8} />
              )}
            </div>
            <h2 id="factory-reset-modal-title">
              {resetting
                ? 'Resetting the device'
                : factoryResetResult?.success
                  ? 'Factory reset done'
                  : factoryResetResult
                    ? 'Unable to factory reset'
                    : 'Factory reset?'}
            </h2>
            <p id="factory-reset-modal-description">
              {factoryResetResult?.success
                ? `${factoryResetResult.message} To set it up again, join the ${deviceConfig.accessPointName} WiFi network.`
                : (factoryResetResult?.message ??
                  (resetting
                    ? 'Clearing the device.'
                    : "The device will forget its WiFi network and laser and clear its screen image, then restart in setup mode. The screen keeps showing the current picture until a new one is sent. The log and this tap's beer library are kept unless you tick them below. Other taps keep their own copies of its beers."))}
            </p>
            {!resetting && !factoryResetResult && (
              <div className="checkbox-options">
                <label className="checkbox-option">
                  <input
                    type="checkbox"
                    checked={clearLog}
                    onChange={(event) => setClearLog(event.target.checked)}
                  />
                  Also clear the log
                </label>
                <label className="checkbox-option">
                  <input
                    type="checkbox"
                    checked={clearBeers}
                    onChange={(event) => setClearBeers(event.target.checked)}
                  />
                  Also clear this tap's beer library
                </label>
              </div>
            )}
            {!resetting && (
              <div className="modal-actions">
                {factoryResetResult ? (
                  <button
                    className="modal-button primary-modal-button"
                    type="button"
                    onClick={() => setFactoryResetDialogOpen(false)}
                  >
                    Close
                  </button>
                ) : (
                  <>
                    <button
                      className="modal-button"
                      type="button"
                      autoFocus
                      onClick={returnToSettings}
                    >
                      Cancel
                    </button>
                    <button
                      className="modal-button destructive-button"
                      type="button"
                      onClick={() => void factoryReset()}
                    >
                      Factory reset
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
};

const root = document.getElementById('root');

if (!root) {
  throw new Error('Root element not found');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);
