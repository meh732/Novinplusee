/// <reference types="vite/client" />

export interface ElectronServerStatus {
  isElectron: boolean;
  isClientOnly?: boolean;
  mode: 'server' | 'client';
  port: number;
  remoteUrl: string;
  dataDir: string;
  pgDataDir: string;
  dbEngine: string;
  lanUrls: string[];
  localUrl: string;
  serverRunning: boolean;
  autoStartWithOs?: boolean;
}

export interface ElectronAPI {
  isElectron: boolean;
  isClientOnly?: boolean;
  platform: string;
  getServerStatus: () => Promise<ElectronServerStatus>;
  switchMode: (mode: 'server' | 'client', remoteUrl?: string) => Promise<ElectronServerStatus>;
  setServerPort: (port: number) => Promise<ElectronServerStatus>;
  setAutoStart?: (enabled: boolean) => Promise<ElectronServerStatus>;
  connectRemoteServer: (remoteUrl: string) => Promise<ElectronServerStatus>;
  openDataDirectory: () => Promise<string>;
  restartServer: () => Promise<ElectronServerStatus>;
}

export interface ElectronClientConfig {
  serverUrl: string;
  recentUrls: string[];
  trustOfflineCert: boolean;
}

export interface ElectronClientTestResult {
  ok: boolean;
  url?: string;
  statusCode?: number;
  dbEngine?: string;
  version?: string;
  error?: string;
}

export interface ElectronClientAPI {
  isElectronClient: boolean;
  platform: string;
  getConfig: () => Promise<ElectronClientConfig>;
  testServer: (url: string, trustOfflineCert?: boolean) => Promise<ElectronClientTestResult>;
  connectServer: (url: string, trustOfflineCert?: boolean) => Promise<{ ok: boolean; url?: string; error?: string }>;
  openConnectScreen: () => Promise<boolean>;
  removeRecentUrl: (url: string) => Promise<ElectronClientConfig>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
    electronClientAPI?: ElectronClientAPI;
  }
}
