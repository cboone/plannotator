import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { INBOX_RUN_START_GRACE_MS } from "@plannotator/core/inbox-run-line";
import { inboxId, type InboxLaunchRecord } from "@plannotator/core/inbox-types";
import { INBOX_BRIDGE_EVENT_PATH, INBOX_BRIDGE_POLL_PATH, parseInboxBridgeCommands } from "@plannotator/shared/inbox/connection";
import { InboxStore } from "@plannotator/shared/inbox/store";
import { FAKE, fakeLaunchHost } from "../../tests/helpers/fake-launch-host";
import { startInboxServer } from "./inbox";
import { createInboxLaunch } from "./inbox-launch";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

function sandbox(enabled: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "plannotator-reply-launch-lock-"));
  const before = process.env.PLANNOTATOR_DATA_DIR;
  process.env.PLANNOTATOR_DATA_DIR = dir;
  cleanup.push(() => {
    if (before === undefined) delete process.env.PLANNOTATOR_DATA_DIR;
    else process.env.PLANNOTATOR_DATA_DIR = before;
    rmSync(dir, { recursive: true });
  });
  writeFileSync(join(dir, "config.json"), JSON.stringify({ inboxLaunch: { enabled }, updateCheck: false }));
  return dir;
}

test("replies to a stopped Inbox launch stay visible and neither the subscription nor the sweep resumes it", async () => {
  const dir = sandbox(false);
  const fake = fakeLaunchHost();
  let now = Date.now();
  const store = InboxStore.open(dir, { now: () => new Date(now) });
  const project = store.ensureProject({ name: "project", root: dir });
  const open = () => {
    const launch = createInboxLaunch({
      store, dataDir: dir, homeDir: dir, live: { runStateOf: () => null },
      serverSession: "test", platform: process.platform, installDirs: [],
      loginEnv: async () => ({ HOME: dir, PATH: "" }), ownEnv: () => ({ HOME: dir, PATH: "" }),
      displayFolder: (path) => path, onChange: () => {}, selfCommand: ["plannotator"],
      readBody: async (req) => await req.json() as Record<string, unknown>,
      json: (body, status = 200) => Response.json(body, { status }),
      hosts: () => [fake.host], now: () => now,
    });
    cleanup.push(() => launch.stop());
    return launch;
  };
  // Simulate an existing record and process without using the Inbox's start entry point.
  const record: InboxLaunchRecord = { id: inboxId("lch"), agent: FAKE, session_ref: null, folder: dir, scratch: false, started_at: new Date(now).toISOString() };
  const started = await fake.host.start(record, { name: "Task", login: {} });
  if (!started.ok) throw new Error(started.text);
  const to = { host: FAKE, session: started.session };
  const root = store.startPersonThread({ project_id: project.id, to, launch: { ...record, session_ref: started.ref }, body: "Do the task.", idempotency_key: "root" }).message;
  store.recordDelivery(root.id, to);
  const note = store.sendMessage({ project_id: project.id, author: { kind: "agent", name: "Fake Agent", ...to }, body: "Done.", idempotency_key: "note", reply_to: root.id }).message;
  let launch = open();
  const route = (action: string) => {
    const path = `/api/inbox/launch/${record.id}/${action}`;
    return launch.route(new Request("http://127.0.0.1" + path, { method: "POST", body: JSON.stringify({ serverSession: "test" }) }), path, "local");
  };
  expect((await route("stop"))?.status).toBe(200);
  expect(fake.calls).toContain(`stop ${started.ref}`);
  now += INBOX_RUN_START_GRACE_MS + 1;
  const first = store.sendReply(note.id, { words: "One more thing.", idempotency_key: "first" }).reply;
  await Bun.sleep(0);
  expect(fake.calls.filter((call) => call.startsWith("resume "))).toEqual([]);
  launch.stop();
  const second = store.sendReply(note.id, { words: "And another.", idempotency_key: "second" }).reply;
  launch = open();
  launch.sweep(false);
  await Bun.sleep(0);
  expect(fake.calls.filter((call) => call.startsWith("resume "))).toEqual([]);
  expect(store.thread(root.id)?.messages.slice(-2)).toMatchObject([{ id: first.id, body: first.body }, { id: second.id, body: second.body }]);
  expect(launch.resumes(root.id, to.session)).toBe(false);
  for (const action of ["open", "retry", "trust"]) {
    const refused = (await route(action))!;
    expect(await refused.json()).toMatchObject({ code: "launch_off" });
  }
});

test("the Inbox bridge still delivers a reply to a session it did not launch", async () => {
  const dir = sandbox(false);
  const server = await startInboxServer({ dataDir: dir, binaryPath: null, readProjectRepo: async () => null });
  cleanup.push(() => server.stop());
  const session = { host: "claude-code", session: "ses-ordinary" };
  const project = server.store.ensureProject({ name: "project", root: dir });
  const asked = server.store.sendMessage({ project_id: project.id, author: { kind: "agent", name: "Claude Code", ...session }, body: "Which job?", wakes: true, idempotency_key: "asked" }).message;
  const post = (path: string, body: unknown) => fetch(`http://127.0.0.1:${server.port}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${server.token}` }, body: JSON.stringify(body),
  });
  const poll = async () => {
    const response = await post(INBOX_BRIDGE_POLL_PATH, { ...session, project_path: dir, waitMs: 0 });
    expect(response.status).toBe(200);
    return parseInboxBridgeCommands(await response.text());
  };
  expect(await poll()).toEqual([]);
  const response = await post(`/api/inbox/messages/${asked.id}/reply`, { serverSession: server.serverSession, words: "Run the ledger job.", idempotency_key: "reply" });
  expect(response.status).toBe(200);
  const { reply } = await response.json() as { reply: { id: string } };
  expect((await poll()).map((command) => command.id)).toEqual([reply.id]);
  expect((await post(INBOX_BRIDGE_EVENT_PATH, { ...session, type: "delivered", id: reply.id })).status).toBe(200);
  expect(server.store.message(reply.id)?.delivery).toMatchObject({ ...session, state: "delivered" });
});
