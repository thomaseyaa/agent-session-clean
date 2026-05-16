import { useEffect, useMemo, useState } from "react";
import { Box, Text, useApp, useInput, useStdout } from "ink";
import {
  scan,
  scanPeripherals,
  formatBytes,
  formatAge,
  shortDisplayPath,
  type ProjectEntry,
  type PeripheralBucket,
} from "./scanner.js";
import { deleteProjects, deletePeripherals } from "./cleanup.js";

const MIN_AGE_DAYS = 3;
const AUTO_SELECT_DAYS = 7;

type Mode = "loading" | "list" | "confirm" | "deleting" | "done";

type Row =
  | { kind: "project"; project: ProjectEntry; locked: boolean }
  | { kind: "peripheral"; bucket: PeripheralBucket };

function ageColor(days: number, locked: boolean): string {
  if (locked) return "green";
  if (days < AUTO_SELECT_DAYS) return "yellow";
  return "red";
}

function ageIcon(days: number, locked: boolean): string {
  if (locked) return "🟢";
  if (days < AUTO_SELECT_DAYS) return "🟡";
  return "🔴";
}

function pad(s: string, n: number): string {
  if (s.length >= n) return s.slice(0, n - 1) + "…";
  return s + " ".repeat(n - s.length);
}

function padLeft(s: string, n: number): string {
  if (s.length >= n) return s;
  return " ".repeat(n - s.length) + s;
}

export function App({ onExit }: { onExit: () => void }) {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const [mode, setMode] = useState<Mode>("loading");
  const [projects, setProjects] = useState<ProjectEntry[]>([]);
  const [peripherals, setPeripherals] = useState<PeripheralBucket[]>([]);
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [forced, setForced] = useState<Set<string>>(new Set());
  const [scrollTop, setScrollTop] = useState(0);
  const [result, setResult] = useState<{ projects: number; bytes: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const termRows = stdout?.rows ?? 30;
  const visibleRows = Math.max(8, termRows - 10);

  useEffect(() => {
    (async () => {
      try {
        const [p, peri] = await Promise.all([scan(), scanPeripherals(MIN_AGE_DAYS)]);
        setProjects(p);
        setPeripherals(peri.filter((b) => b.eligibleFiles > 0));
        const auto = new Set<string>();
        for (const proj of p) {
          if (proj.liveSessions.length === 0 && proj.ageDays >= AUTO_SELECT_DAYS) {
            auto.add(`p:${proj.dirName}`);
          }
        }
        for (const b of peri) {
          if (b.eligibleFiles > 0) auto.add(`b:${b.name}`);
        }
        setSelected(auto);
        setMode("list");
      } catch (e) {
        setError(String(e));
        setMode("done");
      }
    })();
  }, []);

  const rows: Row[] = useMemo(() => {
    const r: Row[] = [];
    for (const project of projects) {
      const hardLock = project.ageDays < MIN_AGE_DAYS;
      const liveLock = project.liveSessions.length > 0;
      const isForced = forced.has(`p:${project.dirName}`);
      const locked = !isForced && (hardLock || liveLock);
      r.push({ kind: "project", project, locked });
    }
    for (const bucket of peripherals) {
      r.push({ kind: "peripheral", bucket });
    }
    return r;
  }, [projects, peripherals, forced]);

  function rowKey(row: Row): string {
    return row.kind === "project" ? `p:${row.project.dirName}` : `b:${row.bucket.name}`;
  }

  function isLocked(row: Row): boolean {
    return row.kind === "project" && row.locked;
  }

  useEffect(() => {
    if (cursor < scrollTop) setScrollTop(cursor);
    else if (cursor >= scrollTop + visibleRows) setScrollTop(cursor - visibleRows + 1);
  }, [cursor, scrollTop, visibleRows]);

  useInput((input, key) => {
    if (mode === "list") {
      if (input === "q" || key.escape) {
        exit();
        onExit();
        return;
      }
      if (key.upArrow || input === "k") setCursor((c) => Math.max(0, c - 1));
      else if (key.downArrow || input === "j") setCursor((c) => Math.min(rows.length - 1, c + 1));
      else if (input === " ") {
        const row = rows[cursor];
        if (!row || isLocked(row)) return;
        const k = rowKey(row);
        setSelected((s) => {
          const next = new Set(s);
          if (next.has(k)) next.delete(k);
          else next.add(k);
          return next;
        });
      } else if (input === "F" || input === "!") {
        const row = rows[cursor];
        if (!row || row.kind !== "project") return;
        const hardLock = row.project.ageDays < MIN_AGE_DAYS;
        const liveLock = row.project.liveSessions.length > 0;
        if (!hardLock && !liveLock) return;
        const k = `p:${row.project.dirName}`;
        setForced((s) => {
          const next = new Set(s);
          if (next.has(k)) {
            next.delete(k);
            setSelected((sel) => {
              const n2 = new Set(sel);
              n2.delete(k);
              return n2;
            });
          } else {
            next.add(k);
          }
          return next;
        });
      } else if (input === "a") {
        setSelected((s) => {
          const next = new Set(s);
          const allSelectable = rows.filter((r) => !isLocked(r)).map(rowKey);
          const allSelected = allSelectable.every((k) => next.has(k));
          if (allSelected) {
            for (const k of allSelectable) next.delete(k);
          } else {
            for (const k of allSelectable) next.add(k);
          }
          return next;
        });
      } else if (key.return) {
        const anySelected = rows.some((r) => selected.has(rowKey(r)));
        if (anySelected) setMode("confirm");
      }
    } else if (mode === "confirm") {
      if (input === "y") {
        setMode("deleting");
        (async () => {
          const projectsToDelete = projects.filter((p) => selected.has(`p:${p.dirName}`));
          const bucketsToDelete = peripherals.filter((b) => selected.has(`b:${b.name}`));
          const a = await deleteProjects(projectsToDelete, MIN_AGE_DAYS, forced);
          const b = await deletePeripherals(bucketsToDelete, MIN_AGE_DAYS);
          setResult({
            projects: a.deletedProjects,
            bytes: a.deletedBytes + b.deletedBytes,
          });
          setMode("done");
        })();
      } else if (input === "n" || key.escape) {
        setMode("list");
      }
    } else if (mode === "done") {
      exit();
      onExit();
    }
  });

  if (mode === "loading") {
    return (
      <Box padding={1}>
        <Text>Scan des caches d'agents en cours…</Text>
      </Box>
    );
  }

  if (mode === "deleting") {
    return (
      <Box padding={1}>
        <Text>Suppression en cours…</Text>
      </Box>
    );
  }

  if (mode === "done") {
    return (
      <Box flexDirection="column" padding={1}>
        {error ? (
          <Text color="red">Erreur: {error}</Text>
        ) : result ? (
          <>
            <Text color="green">
              ✓ {result.projects} projet(s) supprimés · {formatBytes(result.bytes)} libérés
            </Text>
            <Text dimColor>(appuie sur une touche pour quitter)</Text>
          </>
        ) : (
          <Text dimColor>Aucune suppression. À demain.</Text>
        )}
      </Box>
    );
  }

  const selectedProjects = projects.filter((p) => selected.has(`p:${p.dirName}`));
  const selectedBuckets = peripherals.filter((b) => selected.has(`b:${b.name}`));
  const totalSelectedBytes =
    selectedProjects.reduce((acc, p) => acc + p.totalBytes, 0) +
    selectedBuckets.reduce((acc, b) => acc + b.eligibleBytes, 0);
  const lockedProjects = projects.filter(
    (p) => !forced.has(`p:${p.dirName}`) && (p.liveSessions.length > 0 || p.ageDays < MIN_AGE_DAYS),
  );
  const lockedBytes = lockedProjects.reduce((acc, p) => acc + p.totalBytes, 0);

  const forcedProjects = selectedProjects.filter((p) => forced.has(`p:${p.dirName}`));

  if (mode === "confirm") {
    return (
      <Box flexDirection="column" padding={1} borderStyle="round" borderColor={forcedProjects.length > 0 ? "red" : "yellow"}>
        <Text bold color={forcedProjects.length > 0 ? "red" : "yellow"}>
          {forcedProjects.length > 0 ? "⚠ Confirmer suppression FORCÉE" : "Confirmer la suppression"}
        </Text>
        <Box marginTop={1} flexDirection="column">
          {selectedProjects.length > 0 && (
            <Text>
              · {selectedProjects.length} projet(s) ({formatBytes(selectedProjects.reduce((a, p) => a + p.totalBytes, 0))})
            </Text>
          )}
          {selectedBuckets.length > 0 && (
            <Text>
              · {selectedBuckets.length} cache(s) périphérique ({formatBytes(selectedBuckets.reduce((a, b) => a + b.eligibleBytes, 0))})
            </Text>
          )}
          {forcedProjects.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text color="red" bold>
                ⚠ {forcedProjects.length} projet(s) forcé(s) :
              </Text>
              {forcedProjects.map((p) => {
                const reasons: string[] = [];
                if (p.liveSessions.length > 0) reasons.push(`live PID ${p.liveSessions.map((s) => s.pid).join(",")}`);
                if (p.ageDays < MIN_AGE_DAYS) reasons.push(`${formatAge(p.ageDays)}`);
                return (
                  <Text key={p.dirName} color="red">
                    · {shortDisplayPath(p.displayPath)} ({reasons.join(" · ")})
                  </Text>
                );
              })}
              <Text color="red" dimColor>
                Tu bypass les garde-fous. Risque de corruption ou perte d'historique.
              </Text>
            </Box>
          )}
          <Box marginTop={1}>
            <Text bold>Total: {formatBytes(totalSelectedBytes)}</Text>
          </Box>
        </Box>
        <Box marginTop={1}>
          <Text>Confirmer ? </Text>
          <Text color="green">y</Text>
          <Text> / </Text>
          <Text color="red">n</Text>
        </Box>
      </Box>
    );
  }

  const visible = rows.slice(scrollTop, scrollTop + visibleRows);

  return (
    <Box flexDirection="column" padding={1}>
      <Box>
        <Text bold>🧹 agent-session-clean</Text>
        <Text dimColor> · {rows.length} entrées · seuil de sécurité {MIN_AGE_DAYS}j</Text>
      </Box>
      <Box>
        <Text dimColor>↑↓: nav  ·  space: toggle  ·  a: tout  ·  </Text>
        <Text color="red">F/!: force</Text>
        <Text dimColor>  ·  enter: supprimer  ·  q: quitter</Text>
      </Box>

      <Box flexDirection="column" marginTop={1}>
        {visible.map((row, i) => {
          const globalIdx = scrollTop + i;
          const isCursor = globalIdx === cursor;
          const key = rowKey(row);
          const checked = selected.has(key);
          const locked = isLocked(row);

          if (row.kind === "project") {
            const p = row.project;
            const display = shortDisplayPath(p.displayPath);
            const live = p.liveSessions.length > 0;
            const isForced = forced.has(`p:${p.dirName}`);
            const box = locked ? "🔒" : checked ? "☑" : "☐";
            return (
              <Box key={key}>
                <Text color={isCursor ? "cyan" : undefined} bold={isCursor}>
                  {isCursor ? "▶ " : "  "}
                </Text>
                <Text>{box} </Text>
                <Text>{ageIcon(p.ageDays, locked)} </Text>
                <Text color={isCursor ? "white" : undefined}>{pad(display, 38)} </Text>
                <Text color={ageColor(p.ageDays, locked)}>{pad(formatAge(p.ageDays), 14)}</Text>
                <Text>{padLeft(formatBytes(p.totalBytes), 10)} </Text>
                <Text dimColor>{padLeft(`${p.sessionCount}s`, 5)}</Text>
                {live && !isForced && <Text color="magenta"> ● LIVE×{p.liveSessions.length}</Text>}
                {isForced && <Text color="red" bold> ⚠ FORCE{live ? `×${p.liveSessions.length}` : ""}</Text>}
              </Box>
            );
          } else {
            const b = row.bucket;
            return (
              <Box key={key}>
                <Text color={isCursor ? "cyan" : undefined} bold={isCursor}>
                  {isCursor ? "▶ " : "  "}
                </Text>
                <Text>{checked ? "☑" : "☐"} </Text>
                <Text>🧽 </Text>
                <Text color={isCursor ? "white" : undefined}>{pad(`cache: ${b.name}`, 38)} </Text>
                <Text dimColor>{pad(`${b.eligibleFiles} fichiers`, 14)}</Text>
                <Text>{padLeft(formatBytes(b.eligibleBytes), 10)} </Text>
                <Text dimColor>     </Text>
              </Box>
            );
          }
        })}
        {rows.length > visibleRows && (
          <Text dimColor>
            ── {scrollTop + 1}-{Math.min(rows.length, scrollTop + visibleRows)} / {rows.length} ──
          </Text>
        )}
      </Box>

      <Box marginTop={1} flexDirection="column">
        <Text>
          <Text color="cyan">Sélectionné:</Text> {selectedProjects.length + selectedBuckets.length} entrées ·{" "}
          <Text bold>{formatBytes(totalSelectedBytes)}</Text> à libérer
        </Text>
        <Text dimColor>
          Protégé (live ou &lt; {MIN_AGE_DAYS}j): {lockedProjects.length} projets · {formatBytes(lockedBytes)}
        </Text>
      </Box>
    </Box>
  );
}
