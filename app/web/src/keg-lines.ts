// The keg states' lines, from config/keg-lines.json, built into the page as
// __KEG_LINES__ by vite.config.ts (and vitest.config.ts for the tests). They're
// apart from keg-states.ts, so its drawing also loads where nothing is built in,
// such as the voice service (app/voice-service), which draws in Node with the
// lines it loads itself.
import type { KegLines } from './keg-states';

declare const __KEG_LINES__: KegLines;

export const kegLines: KegLines = __KEG_LINES__;
