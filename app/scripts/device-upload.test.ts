import assert from 'node:assert/strict';
import { test } from 'node:test';

import { uploadFirmwareAndFilesystem, type UploadSteps } from './device-upload.ts';

// Steps that record what ran, with any of them replaced.
const stepsWith = (changes: Partial<UploadSteps> = {}) => {
  const ran: string[] = [];
  let keepCount = 0;

  const steps: UploadSteps = {
    keepBuild: () => {
      keepCount++;
      ran.push('keep build');
      return 'aaaaaaaa';
    },
    builtFirmwareId: () => 'aaaaaaaa',
    uploadFirmware: () => {
      ran.push('upload firmware');
    },
    waitForDevice: async () => {
      ran.push('wait for the tap');
    },
    uploadFilesystem: () => {
      ran.push('upload web app');
    },
    log: () => {},
    warn: (message) => {
      ran.push(`warn: ${message}`);
    },
    ...changes,
  };

  return { steps, ran, keepCount: () => keepCount };
};

test('keeps the build before uploading, then uploads the firmware and the web app', async () => {
  const { steps, ran, keepCount } = stepsWith();

  await uploadFirmwareAndFilesystem(steps);

  assert.deepEqual(ran, ['keep build', 'upload firmware', 'wait for the tap', 'upload web app']);
  assert.equal(keepCount(), 1);
});

test('if keeping the build fails, nothing goes to the tap', async () => {
  const { steps, ran } = stepsWith({
    keepBuild: () => {
      throw new Error('disk full');
    },
  });

  await assert.rejects(uploadFirmwareAndFilesystem(steps), /disk full/);

  assert.deepEqual(ran, []);
});

test('if keeping the uploaded build fails, the web app still goes on', async () => {
  const { steps, ran } = stepsWith({
    builtFirmwareId: () => {
      throw new Error('builds folder not writable');
    },
  });

  await uploadFirmwareAndFilesystem(steps);

  assert.deepEqual(ran, [
    'keep build',
    'upload firmware',
    "warn: Couldn't keep the uploaded firmware for reading crash details: " +
      'Error: builds folder not writable',
    'wait for the tap',
    'upload web app',
  ]);
});

test('if the upload rebuilt the firmware, that build is kept too', async () => {
  const { steps, keepCount } = stepsWith({ builtFirmwareId: () => 'bbbbbbbb' });

  await uploadFirmwareAndFilesystem(steps);

  assert.equal(keepCount(), 2);
});
