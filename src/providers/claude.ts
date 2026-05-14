import { readdir, stat, readFile, rm, unlink, rmdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";

const MAX_SESSION_JSON_BYTES = 1_000_000;
import type {
  Provider,
  ProjectEntry,
  PeripheralBucket,
  LiveSession,
  DeleteOutcome,
} from "./types.js";

const ID = "claude";
const LABEL = "Claude Code";
const ROOT = join(homedir(), ".claude");
const PROJECTS_DIR = join(ROOT, "projects");
const SESSIONS_DIR = join(ROOT, "sessions");
const PERIPHERAL_DIRS = ["file-history", "shell-snapshots", "paste-cache", "todos", "tasks"];

function decodeProjectDirName(name: string): string {
  const stripped = name.startsWith("-") ? name.slice(1) : name;
  const candidate = "/" + stripped.replaceAll("-", "/");
  if (existsSync(candidate)) return candidate;

  const parts = stripped.split("-");
  let path = "";
  let i = 0;
  while (i < parts.length) {
    let bestNext = i + 1;
    for (let j = parts.length; j > i; j--) {
      const segment = parts.slice(i, j).join("-");
      const test = path + "/" + segment;
      if (existsSync(test)) {
        bestNext = j;
        break;
      }
    }
    path = path + "/" + parts.slice(i, bestNext).join("-");
    i = bestNext;
  }
  return path || candidate;
}

async function dirStats(dir: string): Promise<{ size: number; mtime: number; jsonlCount: number }> {
  let size = 0;
  let mtime = 0;
  let jsonlCount = 0;
  const stack: string[] = [dir];
  while (stack.length) {
    const current = stack.pop()!;
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          const s = await stat(full);
          size += s.size;
          if (s.mtimeMs > mtime) mtime = s.mtimeMs;
          if (entry.name.endsWith(".jsonl")) jsonlCount++;
        } catch {}
      }
    }
  }
  return { size, mtime, jsonlCount };
}

async function loadLiveSessions(): Promise<LiveSession[]> {
  if (!existsSync(SESSIONS_DIR)) return [];
  const files = await readdir(SESSIONS_DIR);
  const out: LiveSession[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    try {
      const fullPath = join(SESSIONS_DIR, f);
      const s = await stat(fullPath);
      if (!s.isFile() || s.size > MAX_SESSION_JSON_BYTES) continue;
      const raw = await readFile(fullPath, "utf8");
      const content = JSON.parse(raw);
      if (content && typeof content.pid === "number" && typeof content.cwd === "string") {
        out.push({
          pid: content.pid,
          sessionId: typeof content.sessionId === "string" ? content.sessionId : "",
          cwd: content.cwd,
          status: typeof content.status === "string" ? content.status : "unknown",
          updatedAt: typeof content.updatedAt === "number" ? content.updatedAt : 0,
        });
      }
    } catch {}
  }
  return out;
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export const claudeProvider: Provider = {
  id: ID,
  label: LABEL,
  rootDir: ROOT,

  isInstalled() {
    return existsSync(ROOT);
  },

  async scanProjects(): Promise<ProjectEntry[]> {
    if (!existsSync(PROJECTS_DIR)) return [];
    const allLive = (await loadLiveSessions()).filter((s) => isPidAlive(s.pid));
    const dirs = await readdir(PROJECTS_DIR, { withFileTypes: true });
    const now = Date.now();
    const out: ProjectEntry[] = [];

    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const dirName = d.name;
      const absPath = join(PROJECTS_DIR, dirName);
      const displayPath = decodeProjectDirName(dirName);
      const { size, mtime, jsonlCount } = await dirStats(absPath);
      const ageDays = mtime > 0 ? (now - mtime) / 86400000 : Infinity;
      const liveSessions = allLive.filter((s) => s.cwd === displayPath);
      out.push({
        providerId: ID,
        dirName,
        absPath,
        displayPath,
        totalBytes: size,
        sessionCount: jsonlCount,
        lastMtimeMs: mtime,
        ageDays,
        liveSessions,
      });
    }
    return out;
  },

  async scanPeripherals(minAgeDays: number): Promise<PeripheralBucket[]> {
    const cutoff = Date.now() - minAgeDays * 86400000;
    const out: PeripheralBucket[] = [];
    for (const name of PERIPHERAL_DIRS) {
      const path = join(ROOT, name);
      if (!existsSync(path)) continue;
      let eligibleFiles = 0;
      let eligibleBytes = 0;
      const stack: string[] = [path];
      while (stack.length) {
        const current = stack.pop()!;
        let entries;
        try {
          entries = await readdir(current, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          const full = join(current, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (entry.isFile()) {
            try {
              const s = await stat(full);
              if (s.mtimeMs < cutoff) {
                eligibleFiles++;
                eligibleBytes += s.size;
              }
            } catch {}
          }
        }
      }
      out.push({ providerId: ID, name, path, eligibleFiles, eligibleBytes });
    }
    return out;
  },

  async deleteProject(entry: ProjectEntry): Promise<void> {
    if (entry.providerId !== ID) throw new Error(`provider mismatch: ${entry.providerId}`);
    const resolved = resolve(entry.absPath);
    if (!resolved.startsWith(ROOT + "/") || resolved === ROOT) {
      throw new Error(`refused to delete outside ${ROOT}: ${entry.absPath}`);
    }
    await rm(resolved, { recursive: true, force: true });
  },

  async deletePeripheral(bucket: PeripheralBucket, minAgeDays: number): Promise<DeleteOutcome> {
    if (bucket.providerId !== ID) throw new Error(`provider mismatch: ${bucket.providerId}`);
    const resolvedBucket = resolve(bucket.path);
    if (!resolvedBucket.startsWith(ROOT + "/") || resolvedBucket === ROOT) {
      throw new Error(`refused to delete outside ${ROOT}: ${bucket.path}`);
    }
    const cutoff = Date.now() - minAgeDays * 86400000;
    let deletedFiles = 0;
    let deletedBytes = 0;
    const skipped: string[] = [];

    const stack: string[] = [resolvedBucket];
    const emptyDirs: string[] = [];
    while (stack.length) {
      const current = stack.pop()!;
      let entries;
      try {
        entries = await readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const full = join(current, entry.name);
        const resolvedFull = resolve(full);
        if (!resolvedFull.startsWith(ROOT + "/")) {
          skipped.push(`${full} (hors de ${ROOT}, ignoré)`);
          continue;
        }
        if (entry.isDirectory()) {
          stack.push(resolvedFull);
          emptyDirs.push(resolvedFull);
        } else if (entry.isFile()) {
          try {
            const s = await stat(resolvedFull);
            if (s.mtimeMs < cutoff) {
              await unlink(resolvedFull);
              deletedFiles++;
              deletedBytes += s.size;
            }
          } catch (e) {
            skipped.push(`${resolvedFull} (${e})`);
          }
        }
      }
    }
    for (const dir of emptyDirs.reverse()) {
      try {
        await rmdir(dir);
      } catch {}
    }
    return { deletedFiles, deletedBytes, skipped };
  },
};
