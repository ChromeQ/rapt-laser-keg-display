import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A tap the web app's tap switcher links to.
export type TapLink = {
  deviceName: string;
  deviceId: string;
  url: string;
  // Its port on the home's proxy, for reaching it from outside the house
  // (docs/web-app.md, Away from home), if it has one.
  remotePort?: number;
};

export type DeviceConfig = {
  brandName: string;
  deviceName: string;
  deviceId: string;
  hostname: string;
  accessPointName: string;
  uploadHost: string;
  uploadUrl: string;
  outputFileName: string;
  appTitle: string;
  connectTitle: string;
  // Every tap with a profile next to this one, this tap included.
  taps: TapLink[];
};

type DeviceConfigInput = Pick<
  DeviceConfig,
  'brandName' | 'deviceName' | 'deviceId' | 'hostname'
> & {
  remotePort?: unknown;
};

const appDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const repositoryDirectory = path.resolve(appDirectory, '..');
// The device commands require a profile; the web dev server falls back to the
// example.
export const defaultConfigPath = path.join(repositoryDirectory, 'config/example.json');

const requiredKeys: Array<keyof DeviceConfigInput> = [
  'brandName',
  'deviceName',
  'deviceId',
  'hostname',
];

const readInput = (configPath: string): DeviceConfigInput => {
  let value: unknown;

  try {
    value = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Unable to read device config ${configPath}: ${reason}`, { cause: error });
  }

  if (typeof value !== 'object' || value === null) {
    throw new Error(`Device config ${configPath} must contain a JSON object.`);
  }

  for (const key of requiredKeys) {
    if (!(key in value) || typeof value[key as keyof typeof value] !== 'string') {
      throw new Error(`Device config ${configPath} must define a string "${key}".`);
    }

    if ((value[key as keyof typeof value] as string).trim().length === 0) {
      throw new Error(`Device config ${configPath} must define a non-empty "${key}".`);
    }
  }

  const input = value as DeviceConfigInput;

  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(input.hostname)) {
    throw new Error(
      `Device config ${configPath} hostname must contain only lowercase letters, numbers, and internal hyphens.`
    );
  }

  return input;
};

const tapHost = (input: DeviceConfigInput) => `${input.hostname}-${input.deviceId}.local`;

// A profile's optional remotePort, checked.
const readRemotePort = (input: DeviceConfigInput, configPath: string): number | undefined => {
  const port = input.remotePort;

  if (port === undefined) {
    return undefined;
  }

  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      `Device config ${configPath} "remotePort" must be a whole number from 1 to 65535.`
    );
  }

  return port;
};

// The taps with a profile next to this one, such as config/tap-2.json, that share
// its brand and hostname. That leaves out the example, the laser list and anything
// else that isn't a tap's profile; the secrets file is never read.
const readTapList = (configPath: string, input: DeviceConfigInput): TapLink[] => {
  const directory = path.dirname(configPath);
  const taps: TapLink[] = [];

  for (const fileName of fs.readdirSync(directory)) {
    if (!fileName.endsWith('.json') || fileName.startsWith('secrets')) {
      continue;
    }

    let other: DeviceConfigInput;

    try {
      other = readInput(path.join(directory, fileName));
    } catch {
      continue;
    }

    if (other.brandName === input.brandName && other.hostname === input.hostname) {
      const remotePort = readRemotePort(other, path.join(directory, fileName));

      taps.push({
        deviceName: other.deviceName,
        deviceId: other.deviceId,
        url: `http://${tapHost(other)}/`,
        ...(remotePort === undefined ? {} : { remotePort }),
      });
    }
  }

  const ports = taps.flatMap((tap) => (tap.remotePort === undefined ? [] : [tap.remotePort]));

  if (new Set(ports).size !== ports.length) {
    throw new Error(`Two taps' profiles in ${directory} have the same "remotePort".`);
  }

  // "Tap 2" before "Tap 10"
  return taps.sort((a, b) =>
    a.deviceName.localeCompare(b.deviceName, undefined, { numeric: true })
  );
};

export const resolveDeviceConfigPath = (selectedPath = process.env.DEVICE_CONFIG): string =>
  selectedPath ? path.resolve(repositoryDirectory, selectedPath) : defaultConfigPath;

export const loadDeviceConfig = (selectedPath = process.env.DEVICE_CONFIG) => {
  const configPath = resolveDeviceConfigPath(selectedPath);
  const input = readInput(configPath);
  readRemotePort(input, configPath);
  const outputFileStem = input.brandName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const uploadHost = tapHost(input);
  const config: DeviceConfig = {
    ...input,
    accessPointName: `${input.brandName} ${input.deviceName}`,
    uploadHost,
    uploadUrl: `http://${uploadHost}`,
    outputFileName: `${outputFileStem || 'display'}-text.bin`,
    appTitle: `${input.brandName} Display | ${input.deviceName}`,
    connectTitle: `${input.brandName} | Set up ${input.deviceName}`,
    taps: readTapList(configPath, input),
  };

  return { config, configPath };
};

export const printDeviceConfig = (config: DeviceConfig, configPath: string) => {
  console.log(`Device config: ${path.relative(repositoryDirectory, configPath)}`);
  console.log(`Brand: ${config.brandName}`);
  console.log(`Device: ${config.deviceName} (${config.deviceId})`);
  console.log(`Access point: ${config.accessPointName}`);
  console.log(`Hostname: ${config.uploadHost}`);
  console.log(`Taps: ${config.taps.map((tap) => tap.deviceName).join(', ')}`);
};
