import { installedProviders } from "./providers/index.js";
import type { ProjectEntry, PeripheralBucket } from "./providers/types.js";
import { homedir } from "node:os";

export type { ProjectEntry, PeripheralBucket, LiveSession } from "./providers/types.js";

export async function scan(): Promise<ProjectEntry[]> {
  const results = await Promise.all(installedProviders().map((p) => p.scanProjects()));
  const merged = results.flat();
  merged.sort((a, b) => b.totalBytes - a.totalBytes);
  return merged;
}

export async function scanPeripherals(minAgeDays: number): Promise<PeripheralBucket[]> {
  const results = await Promise.all(installedProviders().map((p) => p.scanPeripherals(minAgeDays)));
  return results.flat();
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatAge(days: number): string {
  if (!isFinite(days)) return "—";
  if (days < 1 / 24) return "à l'instant";
  if (days < 1) return `il y a ${Math.round(days * 24)}h`;
  if (days < 30) return `il y a ${Math.round(days)}j`;
  if (days < 365) return `il y a ${Math.round(days / 30)} mois`;
  return `il y a ${(days / 365).toFixed(1)} ans`;
}

export function shortDisplayPath(p: string): string {
  const home = homedir();
  if (p.startsWith(home)) {
    const rest = p.slice(home.length).replace(/^\//, "");
    return rest || "~";
  }
  return p;
}
