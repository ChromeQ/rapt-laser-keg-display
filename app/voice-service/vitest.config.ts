import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Drawing and encoding pictures is slow where the tests also run: in the
    // arm64 image's build, emulated on a laptop, and on the Pi itself.
    testTimeout: 30_000,
  },
});
