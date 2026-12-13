// The order of pnpm device:upload's steps, apart from running them, so it can be
// tested with steps that fail.

export type UploadSteps = {
  // Keeps the built ELF in esp32/builds, returning its firmware ID.
  keepBuild: () => string;
  // The firmware ID of the ELF in the build folder now.
  builtFirmwareId: () => string;
  uploadFirmware: () => void;
  // After an over-the-air firmware upload, until the tap is back.
  waitForDevice: () => Promise<void>;
  uploadFilesystem: () => void;
  log: (message: string) => void;
  warn: (message: string) => void;
};

export const uploadFirmwareAndFilesystem = async (steps: UploadSteps) => {
  // Kept before anything goes to the tap, so if keeping it fails, the tap is
  // left as it was.
  const keptId = steps.keepBuild();

  steps.uploadFirmware();

  // The upload rebuilds only if something changed since the build. If it did,
  // keep that build too, but never stop between the firmware and the web app
  // over it: a tap with new firmware and the old web app is worse than a crash
  // that can't be read.
  try {
    const uploadedId = steps.builtFirmwareId();

    if (uploadedId !== keptId) {
      steps.keepBuild();
    }

    steps.log(`Kept firmware ${uploadedId} for reading crash details (pnpm device:crash)`);
  } catch (error) {
    steps.warn(`Couldn't keep the uploaded firmware for reading crash details: ${error}`);
  }

  await steps.waitForDevice();

  steps.uploadFilesystem();
};
