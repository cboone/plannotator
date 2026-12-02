import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InboxAuthor } from "../packages/core/inbox-types";
import { InboxStore } from "../packages/shared/inbox/store";
import { jsonlInboxLog } from "../packages/shared/inbox/store-log/jsonl-log";

test("repair counts only selected archived items, writes nothing on dry run, and is idempotent", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "plannotator-archive-repair-"));
  try {
    const store = InboxStore.open(dataDir);
    const project = store.ensureProject({ name: "Release", root: "/work/release" });
    const author: InboxAuthor = { kind: "agent", host: "codex", session: "ses_test", name: null };
    const body = ":::question\nShip it?\n\n- [ ] Yes\n- [ ] No\n:::\n\n:::action\nConfirm the release.\n:::";
    const send = (replyTo?: string) =>
      store.sendMessage({ project_id: project.id, author, body, reply_to: replyTo }).message.id;
    const archived = send();
    store.resolveThread(archived, true);
    // The old repeat-archive call wrote no line after this reply.
    const stranded = send(archived);
    const open = send();
    const otherArchive = send();
    store.resolveThread(otherArchive, true, "person");
    const otherReply = send(otherArchive);
    expect(store.questionsOf(stranded).map((item) => item.state)).toEqual(["open", "open"]);

    const log = jsonlInboxLog(join(dataDir, "inbox"));
    const before = log.read();
    const run = (...flags: string[]) => {
      const result = Bun.spawnSync([
        process.execPath, "--no-install", join(import.meta.dir, "inbox-repair-archives.ts"),
        "--data-dir", dataDir, ...flags, archived, open, archived,
      ]);
      expect(result.stderr.toString()).toBe("");
      expect(result.exitCode).toBe(0);
      return result.stdout.toString();
    };
    const affected = '{"threads":1,"questions":1,"actions":1}\n';
    expect(run("--dry-run")).toBe(affected);
    expect(log.read()).toEqual(before);
    expect(run()).toBe(affected);

    const repaired = InboxStore.open(dataDir);
    expect(repaired.questionsOf(stranded).map((item) => item.state)).toEqual(["closed", "closed"]);
    expect(repaired.questionsOf(open).map((item) => item.state)).toEqual(["open", "open"]);
    expect(repaired.threadSummary(open)?.resolved_at).toBeNull();
    expect(repaired.questionsOf(otherReply).map((item) => item.state)).toEqual(["open", "open"]);
    const after = log.read();
    expect(run()).toBe('{"threads":0,"questions":0,"actions":0}\n');
    expect(log.read()).toEqual(after);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
