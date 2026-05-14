import { getProvider } from "./providers/index.js";
import type { ProjectEntry, PeripheralBucket } from "./providers/types.js";

export type DeleteResult = {
  deletedProjects: number;
  deletedFiles: number;
  deletedBytes: number;
  skipped: string[];
};

export async function deleteProjects(
  projects: ProjectEntry[],
  minAgeDays: number,
  forced: Set<string> = new Set(),
): Promise<DeleteResult> {
  let deletedProjects = 0;
  let deletedBytes = 0;
  const skipped: string[] = [];

  for (const p of projects) {
    const isForced = forced.has(`p:${p.dirName}`);
    if (p.ageDays < minAgeDays && !isForced) {
      skipped.push(`${p.displayPath} (< ${minAgeDays}j)`);
      continue;
    }
    if (p.liveSessions.length > 0 && !isForced) {
      skipped.push(`${p.displayPath} (session live)`);
      continue;
    }
    const provider = getProvider(p.providerId);
    if (!provider) {
      skipped.push(`${p.displayPath} (provider inconnu: ${p.providerId})`);
      continue;
    }
    try {
      await provider.deleteProject(p);
      deletedProjects++;
      deletedBytes += p.totalBytes;
    } catch (e) {
      skipped.push(`${p.displayPath} (erreur: ${e})`);
    }
  }

  return { deletedProjects, deletedFiles: 0, deletedBytes, skipped };
}

export async function deletePeripherals(
  buckets: PeripheralBucket[],
  minAgeDays: number,
): Promise<DeleteResult> {
  let deletedFiles = 0;
  let deletedBytes = 0;
  const skipped: string[] = [];

  for (const bucket of buckets) {
    const provider = getProvider(bucket.providerId);
    if (!provider) {
      skipped.push(`${bucket.name} (provider inconnu: ${bucket.providerId})`);
      continue;
    }
    try {
      const outcome = await provider.deletePeripheral(bucket, minAgeDays);
      deletedFiles += outcome.deletedFiles;
      deletedBytes += outcome.deletedBytes;
      skipped.push(...outcome.skipped);
    } catch (e) {
      skipped.push(`${bucket.name} (erreur: ${e})`);
    }
  }

  return { deletedProjects: 0, deletedFiles, deletedBytes, skipped };
}
