# 🧹 agent-session-clean

> Interactive TUI to safely prune AI coding agent session caches.

```
╭───────────── 🧹 agent-session-clean ──────────────────────╮
│ ↑↓: nav · space: toggle · a: tout · F/!: force · enter   │
├───────────────────────────────────────────────────────────┤
│ ▶ ☐ 🟢 work/api                il y a 2h     65.2 MB  12s │
│   ☐ 🟢 work/dashboard          il y a 5h      1.5 MB   3s │
│   ☑ 🟡 personal/blog           il y a 4d      3.1 MB   8s │
│   ☑ 🟡 experiments/cli-tool    il y a 6d      1.0 MB   4s │
│   ☑ 🔴 legacy/landing-v1       il y a 23d   144.0 KB   2s │
│   ☑ 🔴 spike/auth-prototype    il y a 31d   196.0 KB   1s │
│   ☑ 🧽 cache: file-history     1239 files    5.3 MB       │
├───────────────────────────────────────────────────────────┤
│ Selected: 5 entries · 9.7 MB to free                      │
│ Protected (live or < 3d): 2 projects · 66.7 MB            │
╰───────────────────────────────────────────────────────────╯
```

`agent-session-clean` scans the local session caches that AI coding agents leave behind, shows you every project with size, age, and live status, and lets you tick what to nuke. Safety rails prevent you from wiping an active session by accident.

**Today:** Claude Code support. **Coming:** Codex, Aider, Gemini CLI — same TUI, multi-provider scanner.

## Why

AI coding agents store every session transcript on disk plus a pile of peripheral caches. After a few months they bloat to hundreds of MB. Manual cleanup is tedious and risky — you can wipe an active session by accident.

`agent-session-clean` gives you a one-shot morning routine: open the TUI, see what's eating disk, prune what you don't need, keep the rest.

## Install

Clone the repo and link the binary into your `PATH`:

```bash
git clone https://github.com/thomaseyaa/agent-session-clean.git ~/.local/share/agent-session-clean
cd ~/.local/share/agent-session-clean
bun install
bun run build
ln -s "$(pwd)/dist/cli.js" /usr/local/bin/agent-session-clean
```

Then run from anywhere:

```bash
agent-session-clean
```

Alternative — shell alias instead of symlink:

```bash
echo 'alias asc="$HOME/.local/share/agent-session-clean/dist/cli.js"' >> ~/.zshrc
source ~/.zshrc
asc
```

Requires [Bun](https://bun.sh/) ≥ 1.0 to build, then runs on Node ≥ 18.

### Run from source (no build step)

If you'd rather skip the bundling step during development:

```bash
git clone https://github.com/thomaseyaa/agent-session-clean.git
cd agent-session-clean && bun install
bun src/index.tsx
```

## Controls

| Key | Action |
|---|---|
| `↑` `↓` (or `j` `k`) | Navigate |
| `Space` | Toggle row |
| `a` | Select / deselect all unlocked |
| `F` or `!` | Force-unlock a row (live session or < 3 days) |
| `Enter` | Trigger deletion (with confirmation) |
| `q` or `Esc` | Quit |

## Safety rails

Rows are color-coded by age and locked by default if risky:

- 🟢 **Locked** — has a live agent process attached, *or* last activity < 3 days. Press `F`/`!` to override.
- 🟡 **Unlocked, manual** — 3-7 days old. You decide.
- 🔴 **Unlocked, pre-selected** — > 7 days old. Pre-ticked for fast cleanup.
- 🧽 **Peripheral caches** — `file-history`, `paste-cache`, etc. Only files older than the threshold are eligible.

Force-overriding a live session shows a red warning at confirm time with the PIDs that would be affected. **Deleting a project's data also removes the ability to resume its sessions (e.g. `claude --resume`).**

Each provider enforces a resolved path-prefix guard: deletes are refused unless the target sits strictly inside the provider's root directory (e.g. `~/.claude/`). Session metadata files are size-capped before parsing to prevent OOM on malformed input.

## How live sessions are detected (Claude Code)

The Claude Code provider reads each file in `~/.claude/sessions/<pid>.json`, parses the `pid` field, and verifies the process is still alive (`kill -0`). Matching to a project is done by comparing the session's `cwd` to the decoded project path.

## Architecture

```
src/
  providers/
    types.ts        Provider interface + shared types
    claude.ts       Claude Code provider (scan, delete, live detection)
    index.ts        Provider registry
  scanner.ts        Aggregates results across installed providers
  cleanup.ts        Delegates deletes to the matching provider
  ui.tsx            Ink TUI (list, force-override, confirm screen)
  index.tsx         Entry point
```

Adding a new provider (Codex, Aider, Gemini CLI) means writing one file under `src/providers/` that implements the `Provider` interface, and registering it in `providers/index.ts`. The scanner and TUI are provider-agnostic. PRs welcome.

Zero network. Reads and writes only inside agent cache dirs (`~/.claude/` today).

## License

MIT
