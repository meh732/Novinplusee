import type { Express } from 'express';

export interface PostgresEngineInstance {
  mode: string | null;
  pgDataDir: string;
  init(): Promise<PostgresEngineInstance>;
  close(): Promise<void>;
}

export interface AccountingServerCoreResult {
  pgEngine: PostgresEngineInstance;
  broadcastDatabaseUpdate: (updatedDb: unknown, senderClientId?: string, meta?: Record<string, unknown>) => void;
  getLanUrls: () => string[];
}

export function setupAccountingServerCore(
  app: Express,
  options?: {
    port?: number;
    appRoot?: string;
    dataDir?: string;
    pgDataDir?: string;
    enableBotScheduler?: boolean;
    defaultSeed?: Record<string, unknown>;
  }
): Promise<AccountingServerCoreResult>;

export function getLanUrls(port: number): string[];
