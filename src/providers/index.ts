import { claudeProvider } from "./claude.js";
import type { Provider } from "./types.js";

export const providers: Provider[] = [claudeProvider];

export function getProvider(id: string): Provider | undefined {
  return providers.find((p) => p.id === id);
}

export function installedProviders(): Provider[] {
  return providers.filter((p) => p.isInstalled());
}

export type { Provider, ProjectEntry, PeripheralBucket, LiveSession, DeleteOutcome } from "./types.js";
