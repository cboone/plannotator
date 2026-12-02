import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startInboxServer, type InboxServer, type InboxServerOptions } from "./inbox";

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

async function world(config: Record<string, unknown>, options: Partial<InboxServerOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), "plannotator-fork-locks-"));
  const fixture: (typeof worlds)[number] = { root };
  worlds.push(fixture);
  const file = join(root, "config.json");
  writeFileSync(file, JSON.stringify({ updateCheck: false, ...config }));
  process.env.PLANNOTATOR_DATA_DIR = root;
  const server = await startInboxServer({ dataDir: root, binaryPath: null, readProjectRepo: async () => null, ...options });
  fixture.server = server;
  const origin = `http://127.0.0.1:${server.port}`;
  const get = (path: string) => fetch(origin + path);
  const post = (path: string, body: unknown) => fetch(origin + path, {
    method: "POST",
    headers: { Origin: origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { server, origin, get, post, config: () => JSON.parse(readFileSync(file, "utf8")) };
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
  for (const suffix of ["", "/crd_saved", "/seen", "/dropped/seen", "/marks"]) {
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
