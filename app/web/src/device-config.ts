// A tap the tap switcher links to.
export type TapLink = {
  deviceName: string;
  deviceId: string;
  // Its .local address, as at home
  url: string;
  // Its port on the home's proxy, if it has one (tap-url.ts)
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

declare const __DEVICE_CONFIG__: DeviceConfig;

export const deviceConfig: DeviceConfig = __DEVICE_CONFIG__;
