/**
 * Re-archive known affected threads in an offline Inbox data directory.
 * Old archive records do not identify who archived the thread. Supply the
 * thread IDs of failed agent archives so later replies on other threads stay live.
 *
 * bun scripts/inbox-repair-archives.ts --data-dir <directory> --dry-run <thread-id>...
 * Omit --dry-run to apply the same selection.
 */
import { existsSync, statSync } from "node:fs";
import { parseArgs } from "node:util";
import { acquireInboxStartLock, inboxRegistryPath } from "../packages/shared/inbox/registry";
import { inboxDir } from "../packages/shared/inbox/schema";
import { InboxStore } from "../packages/shared/inbox/store";

function repair(dataDir: string, threadIds: string[], dryRun: boolean) {
  if (existsSync(inboxRegistryPath(dataDir))) throw new Error("Stop the Inbox before repairing its archives.");
  const store = InboxStore.openForArchiveRepair(dataDir);
  const counts = { threads: 0, questions: 0, actions: 0 };
  for (const id of threadIds) {
    if (store.message(id)?.thread_id !== id) throw new Error(`Unknown thread ID: ${id}`);
  }
  for (const id of threadIds) {
    const { questions, actions } = store.archivedOpenItems(id);
    if (questions + actions === 0) continue;
    if (!dryRun) store.resolveThread(id, true);
    counts.threads += 1;
    counts.questions += questions;
    counts.actions += actions;
  }
  console.log(JSON.stringify(counts));
}

try {
  const { values, positionals } = parseArgs({
    options: { "data-dir": { type: "string" }, "dry-run": { type: "boolean" } },
    allowPositionals: true,
  });
  const dataDir = values["data-dir"];
  if (!dataDir || positionals.length === 0) {
    throw new Error("Usage: bun scripts/inbox-repair-archives.ts --data-dir <directory> [--dry-run] <thread-id>...");
  }
  if (!statSync(inboxDir(dataDir), { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error("--data-dir must contain an existing Inbox.");
  }
  const dryRun = values["dry-run"] ?? false;
  const release = dryRun ? null : acquireInboxStartLock(dataDir);
  if (!dryRun && !release) throw new Error("The Inbox data directory is locked.");
  try {
    repair(dataDir, [...new Set(positionals)], dryRun);
  } finally {
    release?.();
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
