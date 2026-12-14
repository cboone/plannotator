import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shipMessage, type InboxShip } from "@plannotator/core/inbox-pull-handoff";
import { INBOX_FORK_CODE_REVIEW } from "@plannotator/core/inbox-types";
import { runInboxCapabilityCommand } from "../../apps/hook/server/inbox-capability-command";
import { runInboxAssistantCommand } from "../../apps/hook/server/inbox-assistant-command";
import { runInboxCoordinatorCommand } from "../../apps/hook/server/inbox-coordinator-command";
import { runInboxReviewCommand } from "../../apps/hook/server/inbox-review-command";
import { startInboxServer, type InboxServer, type InboxServerOptions } from "./inbox";
import { createInboxShipStore } from "./inbox-ship-store";
import { createInboxShipWatch } from "./inbox-ship-watch";
import { FAKE, fakeLaunchHost } from "../../tests/helpers/fake-launch-host";

const worlds: { root: string; server?: InboxServer }[] = [];
const previousDataDir = process.env.PLANNOTATOR_DATA_DIR;

afterEach(() => {
  for (const { root, server } of worlds.splice(0)) {
    server?.stop();
    rmSync(root, { recursive: true });
  }
  if (previousDataDir === undefined) delete process.env.PLANNOTATOR_DATA_DIR;
  else process.env.PLANNOTATOR_DATA_DIR = previousDataDir;
});

async function world(config: Record<string, unknown>, options: Partial<InboxServerOptions> = {}, beforeStart?: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "plannotator-fork-locks-"));
  const fixture: (typeof worlds)[number] = { root };
  worlds.push(fixture);
  const file = join(root, "config.json");
  writeFileSync(file, JSON.stringify({ updateCheck: false, ...config }));
  process.env.PLANNOTATOR_DATA_DIR = root;
  beforeStart?.(root);
  const server = await startInboxServer({ dataDir: root, binaryPath: null, readProjectRepo: async () => null, ...options });
  fixture.server = server;
  const origin = `http://127.0.0.1:${server.port}`;
  const get = (path: string) => fetch(origin + path);
  const post = (path: string, body: unknown) => fetch(origin + path, {
    method: "POST",
    headers: { Origin: origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { root, server, origin, get, post, config: () => JSON.parse(readFileSync(file, "utf8")) };
}

test("Board stays off with a saved true value and refuses settings and capability writes", async () => {
  const w = await world({ inboxBoard: true });
  expect(await (await w.get("/api/inbox/settings")).json()).toMatchObject({ board: { on: false } });
  expect(await (await w.get("/api/inbox/capability")).json()).toMatchObject({ capabilities: { board: { on: false } } });
  for (const [path, body] of [
    ["/api/inbox/settings", { board: { on: true } }],
    ["/api/inbox/capability", { capability: "board", on: true }],
  ] as const) {
    const answer = await w.post(path, body);
    expect(answer.ok).toBe(false);
    expect(await answer.json()).toMatchObject({ code: "board_off" });
  }
  expect(w.config().inboxCapabilityFlips?.board).toBeUndefined();
});

test("the fork refuses Board reads, writes and an old card tool call", async () => {
  const w = await world({ inboxBoard: true });
  for (const suffix of ["", "?machines=1", "/crd_saved", "/crd_saved/refs", "/crd_saved/favicon"]) {
    const answer = await w.get("/api/inbox/cards" + suffix);
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ code: "board_off" });
  }
  for (const suffix of ["", "/crd_saved", "/move", "/seen", "/dropped/seen", "/marks"]) {
    const answer = await w.post("/api/inbox/cards" + suffix, {});
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ code: "board_off" });
  }
  const answer = await fetch(w.origin + "/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "card", arguments: {} } }),
  });
  expect(await answer.json()).toMatchObject({ result: { isError: true, content: [{ text: expect.stringContaining("board_off") }] } });
});

test("the fork advertises plan decisions to linked machines without advertising bulk card moves", async () => {
  const w = await world({ inboxBoard: true });
  const { marks } = await (await w.get("/api/inbox/threads")).json();
  const { machines } = await (await w.get("/api/inbox/machines")).json();
  const self = machines.find((machine: { self: boolean }) => machine.self);
  expect(marks).toContain("plan-decisions");
  expect(marks).not.toContain("cards-move");
  expect(self?.marks).toContain("plan-decisions");
  expect(self?.marks).not.toContain("cards-move");
});

test.each(["/api/inbox/board/columns", "/api/inbox/board/columns/place"])("the fork refuses writes to %s", async (path) => {
  const w = await world({ inboxBoard: true });
  const answer = await w.post(path, { serverSession: w.server.serverSession });
  expect(answer.status).toBe(409);
  expect(await answer.json()).toMatchObject({ code: "board_off" });
});

test("Routines stay off with a saved true value and never add a login item", async () => {
  let adds = 0;
  const w = await world({ inboxScheduledThreads: true }, {
    scheduledLogin: {
      add: async () => { adds++; return "added"; },
      remove: async () => {},
    },
  });
  if (process.platform !== "win32") {
    expect(await (await w.get("/api/inbox/settings")).json()).toMatchObject({ scheduled_threads: { on: false } });
    expect(await (await w.get("/api/inbox/capability")).json()).toMatchObject({ capabilities: { routines: { on: false } } });
    for (const [path, body] of [
      ["/api/inbox/settings", { scheduled_threads: { on: true } }],
      ["/api/inbox/capability", { capability: "routines", on: true }],
    ] as const) {
      const answer = await w.post(path, body);
      expect(answer.ok).toBe(false);
      expect(await answer.json()).toMatchObject({ code: "routines_off" });
    }
  }
  expect(w.config().inboxCapabilityFlips?.scheduled_threads).toBeUndefined();
  expect(adds).toBe(0);
});

test("the fork refuses Routine read, creation, edit, approval and run requests", async () => {
  const w = await world({ inboxScheduledThreads: true });
  for (const suffix of ["", "?machines=1", "/sch_saved"]) {
    const answer = await w.get("/api/inbox/scheduled" + suffix);
    expect(answer.status).toBe(404);
    expect(await answer.json()).toMatchObject({ code: "routines_off" });
  }
  for (const suffix of ["", "/preview", "/sch_saved", ...["on", "off", "run", "stop", "seen", "delete", "restore"].map((op) => "/sch_saved/" + op)]) {
    const answer = await w.post("/api/inbox/scheduled" + suffix, { serverSession: w.server.serverSession });
    expect(answer.status).toBe(404);
    expect(await answer.json()).toMatchObject({ code: "routines_off" });
  }
  const answer = await fetch(w.origin + "/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "routine", arguments: {} } }),
  });
  expect(await answer.json()).toMatchObject({ result: { isError: true, content: [{ text: expect.stringContaining("routines_off") }] } });
});

test("all three capability settings read off even with saved true values and Reviews-only selected", async () => {
  const w = await world({ inboxBoard: true, inboxScheduledThreads: true, inboxCodeReview: true, inboxReviewOnly: true });
  expect(await (await w.get("/api/inbox/settings")).json()).toMatchObject({
    board: { on: false },
    ...(process.platform === "win32" ? {} : { scheduled_threads: { on: false } }),
    code_review: { on: false },
    full_inbox: { on: true },
  });
  expect(await (await w.get("/api/inbox/capability")).json()).toMatchObject({ capabilities: { code_review: { on: false } } });
  for (const [path, body] of [
    ["/api/inbox/settings", { code_review: { on: true } }],
    ["/api/inbox/settings", { full_inbox: { on: false } }],
    ["/api/inbox/capability", { capability: "code_review", on: true }],
  ] as const) {
    const answer = await w.post(path, body);
    expect(answer.ok).toBe(false);
    expect(await answer.json()).toMatchObject({ code: "code_review_off" });
  }
});

test("the Reviews-only CLI refuses before inspecting, saving or starting an Inbox", async () => {
  const unexpected = () => { throw new Error("Reviews-only CLI tried to proceed"); };
  const errors: string[] = [];
  const result = await runInboxReviewCommand({
    firstRun: true, load: unexpected, save: unexpected, markOn: unexpected,
    runningInbox: unexpected, ensureInbox: unexpected, openUrl: unexpected,
    stdout: unexpected, stderr: (line) => errors.push(line),
  });
  expect(result).toBe(1);
  expect(errors).toEqual([expect.stringContaining("code_review_off")]);
});

test("Coordinator cannot enable agent launches through settings, routes or CLI", async () => {
  const w = await world({ experimental: { coordinator: true } });
  const settings = await (await w.get("/api/inbox/settings")).json();
  expect(settings.experimental).not.toHaveProperty("coordinator");
  const save = await w.post("/api/inbox/settings", { experimental: { coordinator: true } });
  expect(await save.json()).toMatchObject({ code: "launch_off" });
  for (const path of ["/api/inbox/coordinators", "/api/inbox/coordinator"]) {
    expect((await w.get(path)).status).toBe(404);
  }
  const errors: string[] = [];
  const unexpected = async () => { throw new Error("Coordinator reached the Inbox"); };
  expect(await runInboxCoordinatorCommand(["--help"], {
    env: {}, coordinatorOn: () => true, runningInbox: unexpected, ensureRunning: unexpected,
    out: unexpected, err: (line) => errors.push(line),
  })).toBe(1);
  expect(errors).toEqual([expect.stringContaining("launch_off")]);
});

test("the Inbox assistant stays hidden with a saved switch and refuses enablement", async () => {
  const w = await world({ experimental: { assistant: true } });
  const settings = await (await w.get("/api/inbox/settings")).json();
  expect(settings.experimental).not.toHaveProperty("assistant");
  expect(await (await w.get("/api/inbox/assistant")).json()).toMatchObject({ code: "assistant_off" });
  const save = await w.post("/api/inbox/settings", { experimental: { assistant: true } });
  expect(await save.json()).toMatchObject({ code: "launch_off" });
  const errors: string[] = [];
  expect(await runInboxAssistantCommand(["ast_test", "--session", "session", "--why", "It fits."], {
    ensureRunning: async () => { throw new Error("Assistant reached the Inbox"); },
    err: (line) => errors.push(line),
  })).toBe(1);
  expect(errors).toEqual([expect.stringContaining("assistant_off")]);
});

test("Super Threads advertise the watch hold and refuse new watch triggers", async () => {
  const w = await world({ experimental: { super: true } }, { superGithubToken: async () => null });
  const route = "/api/inbox/super";
  expect(await (await w.get(route)).json()).toMatchObject({ watches: false });
  const session = { serverSession: w.server.serverSession };
  const triggers = [{ kind: "watch", what: "New events", every_minutes: 10 }];
  const created = await w.post(route, { ...session, name: "Event feed", triggers: [{ kind: "github" }] });
  expect(created.status).toBe(201);
  const { super: feed } = await created.json();
  for (const [path, input] of [[route, { name: "Scheduled check", triggers }], [route + "/" + feed.id, { triggers }]] as const) {
    const result = await w.post(path, { ...session, ...input });
    expect(await result.json()).toMatchObject({ code: "launch_off" });
  }
  expect(w.server.store.scheduledThreads()).toHaveLength(1);
  expect(w.server.store.scheduledThreads()[0]?.triggers).toEqual([{ kind: "github" }]);

  const existing = w.server.store.scheduledThread(feed.id)!;
  w.server.store.putScheduledThread({ ...existing, triggers, enabled: false });
  for (const [path, input] of [[route + "/" + feed.id, { enabled: true }], [route + "/" + feed.id + "/on", {}]] as const) {
    const result = await w.post(path, { ...session, ...input });
    expect(await result.json()).toMatchObject({ code: "launch_off" });
  }
  expect(w.server.store.scheduledThread(feed.id)?.enabled).toBe(false);
});

test("all four settings read off even when saved on, and launch entry points refuse", async () => {
  const fake = fakeLaunchHost({ adopts: true });
  const w = await world({ inboxBoard: true, inboxCodeReview: true, inboxScheduledThreads: true, inboxLaunch: { enabled: true } }, {
    launchHosts: () => [fake.host],
  });
  expect(await (await w.get("/api/inbox/settings")).json()).toMatchObject({
    board: { on: false }, code_review: { on: false }, scheduled_threads: { on: false }, launch: { enabled: false },
  });
  expect(await (await w.get("/api/inbox/launch/settings")).json()).toMatchObject({ launch: { enabled: false } });
  expect(await (await w.get("/api/inbox/sessions")).json()).not.toHaveProperty("launch");
  expect(await (await w.get("/api/inbox/launch/folders")).json()).toMatchObject({ code: "launch_off" });
  expect(await (await w.get("/api/inbox/launch/places?start_in=orca")).json()).toMatchObject({ code: "launch_off" });
  const project = w.server.store.ensureProject({ root: w.root, name: "project" });
  const asked = w.server.store.sendMessage({
    project_id: project.id, author: { kind: "agent", host: "opencode", session: "ses-ended", name: "OpenCode" },
    body: "Which job?", idempotency_key: "asked", wakes: true,
  }).message;
  const saved = w.server.store.sendReply(asked.id, { words: "The ledger job.", idempotency_key: "saved" }).reply;
  const to = { launch: { agent: FAKE, project_id: project.id } };
  const vibe = { launch: { agent: "mistral-vibe", project_id: project.id } };
  for (const [path, body, code] of [
    ["/api/inbox/launch/settings", { enabled: true }, "launch_off"],
    ["/api/inbox/launch/settings", { full_permissions: true }, "launch_off"],
    ["/api/inbox/launch/settings", { start_in: "orca" }, "launch_off"],
    ["/api/inbox/pulls/docket", {}, "code_review_off"],
    ["/api/inbox/pulls/reviewed", {}, "code_review_off"],
    ["/api/inbox/messages", { to, body: "New session.", idempotency_key: "compose" }, "launch_off"],
    ["/api/inbox/messages", { to: vibe, body: "New session.", idempotency_key: "vibe" }, "launch_off"],
    [`/api/inbox/messages/${asked.id}/reply`, { to, words: "New session.", idempotency_key: "reply" }, "launch_off"],
    [`/api/inbox/messages/${saved.id}/resume`, {}, "launch_off"],
    ["/api/inbox/pulls/risk", { make_now: true }, "code_review_off"],
  ] as const) {
    const answer = await w.post(path, { ...body, serverSession: w.server.serverSession });
    expect(answer.ok).toBe(false);
    expect(await answer.json()).toMatchObject({ code });
  }
  expect(w.config().inboxLaunch).toEqual({ enabled: true });
  expect(w.server.store.launchedRoots()).toEqual([]);
  expect(w.server.store.threadMessageIds(asked.thread_id)).toEqual([asked.id, saved.id]);
  expect(fake.calls).toEqual([]);
});

const oldShip: InboxShip = {
  id: "shp_saved", key: "gh:github.com:sample/project:42", platform: "github",
  url: "https://github.com/sample/project/pull/42", title: "Sample PR", number: 42, repo: "sample/project", host: "github.com",
  project_id: "prj_saved", thread_id: "msg_saved", agent: { host: "claude-code", session: "ses_saved", name: "Claude Code" },
  started_at: "2026-11-26T10:00:00Z", state: "shipping", reason: null, ended_at: null, merged_at: null,
  seen: null, fails: {}, told: [], log: [], bound: true,
};

test("both Ship POST forms refuse and Compose does not publish a Ship instruction", async () => {
  const w = await world({ inboxCodeReview: true });
  for (const body of [
    { key: oldShip.key, thread_id: oldShip.thread_id, to: oldShip.agent },
    { key: oldShip.key, thread_id: oldShip.thread_id, started: true },
  ]) {
    const answer = await w.post("/api/inbox/ships", { ...body, serverSession: w.server.serverSession });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ code: "code_review_off" });
  }
  const body = shipMessage({ ...oldShip, head: "feature", base: "main", head_repo: null, mine: true, author: null });
  for (const to of [oldShip.agent, { launch: { agent: "claude-code", project_id: oldShip.project_id } }]) {
    const answer = await w.post("/api/inbox/messages", { body, idempotency_key: "ship-new-thread", to, serverSession: w.server.serverSession });
    expect(answer.ok).toBe(false);
    expect(await answer.json()).toMatchObject({ code: "code_review_off" });
  }
});

test("a Ship saved on disk is not watched and can still be stopped", async () => {
  const w = await world({ inboxCodeReview: true }, {}, (root) => createInboxShipStore(root).put(oldShip));
  const disk = createInboxShipStore(w.root);
  expect(disk.byId(oldShip.id)?.state).toBe("shipping");
  let reads = 0;
  const watch = createInboxShipWatch({
    ships: disk,
    available: INBOX_FORK_CODE_REVIEW,
    read: async () => { reads++; return null; },
    note: () => { throw new Error("A locked Ship woke the agent"); },
  });
  try {
    watch.resume();
    await watch.tick();
    await watch.look(oldShip.key);
    expect(reads).toBe(0);
  } finally {
    watch.close();
  }
  const stopped = await w.post("/api/inbox/ships/stop", { id: oldShip.id, serverSession: w.server.serverSession });
  expect(stopped.status).toBe(200);
  expect(await stopped.json()).toMatchObject({ ship: { id: oldShip.id, state: "stopped" } });
  expect(createInboxShipStore(w.root).byId(oldShip.id)?.state).toBe("stopped");
});

test("the capability CLI surfaces each fork refusal from the local Inbox", async () => {
  const w = await world({});
  for (const [capability, code] of [["board", "board_off"], ["code_review", "code_review_off"], ["routines", "routines_off"]]) {
    if (capability === "routines" && process.platform === "win32") continue;
    const errors: string[] = [];
    const result = await runInboxCapabilityCommand([capability!, "on"], {
      cwd: w.root,
      env: { CODEX_THREAD_ID: "019a2b3c-1111-7222-8333-444455556666" },
      ensureRunning: async () => { throw new Error("CLI should use the Inbox fixture"); },
      fetchRoute: (path, init) => fetch(w.origin + path, { ...init, headers: { "Content-Type": "application/json" } }),
      out: () => { throw new Error("a refused capability has no stdout"); },
      err: (line) => errors.push(line),
    });
    expect(result).toBe(1);
    expect(errors).toEqual([expect.stringContaining(code!)]);
  }
});

test("a linked Inbox cannot flip the locked capabilities, while a Checklist flip still syncs", async () => {
  const peer = "ibx_01K0000000000000000000000Q";
  const self = "ibx_01K00000000000000000000009";
  const stamp = { on: true, at: Date.now(), by: peer };
  const called: string[] = [];
  const door = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch(req) {
      const route = new URL(req.url).pathname.replace("/api/inbox/device/", "");
      called.push(route);
      if (route === "health") return Response.json({ ok: true, inbox_id: peer, machine_links: 1, version: "0.29.10", launch_from_machines: 1 });
      if (route === "events") return new Response(new ReadableStream({
        start: (controller) => controller.enqueue(new TextEncoder().encode('event: hello\ndata: {"cursor":0}\n\n')),
      }), { headers: { "Content-Type": "text/event-stream" } });
      if (route === "threads") return Response.json({
        cursor: 0, sections: [], projects: [], pins: [], marks: ["capability-set", "cards", "routines", "ships"],
        capability_set: { board: stamp, code_review: stamp, scheduled_threads: stamp, steps: stamp },
      });
      if (route === "sessions") return Response.json({ projects: [], home: "~", launch: { agents: [] } });
      return Response.json({ ok: true });
    },
  });
  try {
    const w = await world({ inboxBoard: false, inboxCodeReview: false, inboxScheduledThreads: false, inboxSteps: false }, { phones: false }, (root) => {
      const dir = join(root, "inbox");
      mkdirSync(dir);
      writeFileSync(join(dir, "machines.json"), JSON.stringify({
        v: 1, self: { id: self },
        links: [{ id: peer, name: "Test peer", token: "tok_test", transport: { kind: "tailnet", url: `http://127.0.0.1:${door.port}` }, device_id: null, linked_at: new Date().toISOString() }],
      }));
    });
    for (let tries = 0; tries < 200 && w.config().inboxSteps !== true; tries++) await Bun.sleep(10);
    expect(w.config()).toMatchObject({ inboxSteps: true, inboxBoard: false, inboxCodeReview: false, inboxScheduledThreads: false });
    const base = "/api/inbox/m/" + peer;
    for (const [route, code] of [
      ["cards", "board_off"],
      ["cards/move", "board_off"],
      ["scheduled", "routines_off"],
      ["ships", "code_review_off"],
      ["pulls/docket", "code_review_off"],
      ["pulls/reviewed", "code_review_off"],
    ]) {
      const answer = await w.post(base + "/" + route, { serverSession: w.server.serverSession });
      expect(answer.ok).toBe(false);
      expect(await answer.json()).toMatchObject({ code });
      expect(called).not.toContain(route!);
    }
    for (const [key, code] of [["board", "board_off"], ["scheduled_threads", "routines_off"], ["code_review", "code_review_off"]]) {
      const answer = await w.post(base + "/capabilities", { [key!]: { on: true }, serverSession: w.server.serverSession });
      expect(answer.ok).toBe(false);
      expect(await answer.json()).toMatchObject({ code });
    }
    expect(called).not.toContain("capabilities");
    expect(await (await w.get(base + "/sessions")).json()).toEqual({ projects: [], home: "~" });
    expect(await (await w.get(base + "/launch/places?start_in=orca")).json()).toMatchObject({ code: "launch_off" });
    expect(called).not.toContain("launch/places");
    const to = { launch: { agent: FAKE, scratch: true } };
    for (const [route, body] of [
      ["messages", { to }],
      ["messages/msg_peer/reply", { to }],
      ["messages/msg_peer/resume", {}],
      ["launch/lch_peer/retry", {}],
      ["launch/lch_peer/trust", {}],
    ] as const) {
      expect(await (await w.post(base + "/" + route, { ...body, serverSession: w.server.serverSession })).json()).toMatchObject({ code: "launch_off" });
      expect(called).not.toContain(route);
    }
  } finally {
    door.stop(true);
  }
});

test("old window claims cannot show the locked features' intros or record a deferral", async () => {
  const w = await world({}, { version: "0.29.10", codeReviewOffer: true });
  for (const id of ["board", "code_review", "review_welcome", "routines", "launch_tip"]) {
    for (const answer of [undefined, "not_now"]) {
      const response = await w.post("/api/inbox/reveal", { id, answer, serverSession: w.server.serverSession });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ show: false });
    }
  }
  const board = await w.post("/api/inbox/board/intro", { serverSession: w.server.serverSession });
  expect(await board.json()).toEqual({ show: false });
});
