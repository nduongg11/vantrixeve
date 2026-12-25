import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vantri.peakzone',
  appName: 'PEAKZONE',
  webDir: 'www',
  bundledWebRuntime: false,
  loggingBehavior: 'production',
  ios: { contentInset: 'automatic' },
  android: { allowMixedContent: false }
};

export default config;
