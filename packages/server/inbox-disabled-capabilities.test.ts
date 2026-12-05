import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { blockKeyHash8 } from "@plannotator/core/question-block";
import { startInboxServer, type InboxServer } from "./inbox";

const VALUE = "TEST_ONLY_LEGACY_VAULT_VALUE";
const AGENT = { agent_session: "ses_removed", agent_host: "claude-code", agent_name: "Claude Code" };
const roots: string[] = [];
const servers: InboxServer[] = [];
const clients: Client[] = [];
type Sent = { message_id: string; thread_id: string };

afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
  for (const server of servers.splice(0)) server.stop();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

test("Inbox routes and MCP cannot start Run or save or read Secret", async () => {
  expect(process.env.PLANNOTATOR_RELAY_URL).toBe("http://127.0.0.1:9");
  const root = realpathSync(mkdtempSync(join(tmpdir(), "plannotator-disabled-run-")));
  roots.push(root);
  const dataDir = join(root, "data");
  const vault = join(dataDir, "inbox", "secrets");
  const saved = join(vault, "old-item.txt");
  mkdirSync(vault, { recursive: true });
  writeFileSync(saved, VALUE);
  const refuseLaunch = async () => { throw new Error("removed route attempted to open an app"); };
  const server = await startInboxServer({
    dataDir,
    binaryPath: null,
    phones: true,
    openInLauncher: {
      platform: "mac",
      apps: () => [],
      reveal: refuseLaunch,
      openWithApp: refuseLaunch,
      openWithSystemDefault: refuseLaunch,
    },
  });
  servers.push(server);
  const origin = `http://127.0.0.1:${server.port}`;
  const client = new Client({ name: "fork-capabilities-test", version: "1.0.0" });
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));

  const marker = join(root, "command-ran");
  const command = "printf ran > command-ran";
  const body = [":::run", "Write a marker", "", "```sh", command, "```", ":::", "", ":::secret", "TEST_KEY", "Sample value.", ":::"].join("\n");
  const sentResult = await client.callTool({ name: "send_message", arguments: { ...AGENT, project_path: root, body } });
  const sent = (sentResult as { structuredContent: Sent }).structuredContent;
  expect(sent.message_id).toMatch(/^msg_/);
  const ordinaryReply = await fetch(`${origin}/api/inbox/messages/${sent.message_id}/reply`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ words: "Saved TEST_KEY on this computer.", idempotency_key: "legacy-note", serverSession: server.serverSession }),
  });
  expect(ordinaryReply.ok).toBe(true);

  const made = await fetch(`${origin}/api/inbox/pairing`, { method: "POST", body: "{}" });
  const { offer } = await made.json() as { offer: { code: string } };
  const pairing = await fetch(`${origin}/api/inbox/device/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: offer.code, name: "Test phone", platform: "ios" }),
  });
  const { token } = await pairing.json() as { token: string };
  expect(pairing.ok).toBe(true);
  expect(typeof token).toBe("string");

  const operations = [
    { action: "run", method: "GET" },
    ...["start", "stop", "terminal"].map((op) => ({ action: "run", method: "POST", body: { command, op, key: `r-${blockKeyHash8(command)}` } })),
    { action: "secret", method: "GET" },
    { action: "secret", method: "POST", body: { name: "TEST_KEY", value: "new-test-value" } },
    { action: "secret", method: "POST", body: { name: "TEST_KEY", value: null } },
  ];
  for (const [index, operation] of operations.entries()) {
    for (const [prefix, headers] of [
      ["/api/inbox", { Origin: origin }],
      ["/api/inbox/device", { Authorization: `Bearer ${token}` }],
    ] as const) {
      const response = await fetch(`${origin}${prefix}/messages/${sent.message_id}/${operation.action}`, {
        method: operation.method,
        headers: { ...headers, "Content-Type": "application/json" },
        ...(operation.body ? { body: JSON.stringify({ ...operation.body, serverSession: server.serverSession, idempotency_key: `removed-${index}` }) } : {}),
      });
      expect([prefix, operation.method, operation.action, response.status]).toEqual([prefix, operation.method, operation.action, 404]);
      expect(await response.text()).not.toContain(VALUE);
    }
  }

  const unavailable = ["run_command", "read_run", "save_secret", "read_secret", "list_secrets"];
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name)).toContain("read_thread");
  for (const name of unavailable) {
    expect(tools.map((tool) => tool.name)).not.toContain(name);
    const response = await client.callTool({ name, arguments: {} }).catch((error: Error) => {
      expect(error.message).toMatch(/(?:unknown|not found|not registered|unsupported)/i);
      return { isError: true };
    });
    expect(response.isError).toBe(true);
  }

  const thread = await client.callTool({ name: "read_thread", arguments: { agent_session: AGENT.agent_session, thread_id: sent.thread_id } });
  expect(JSON.stringify(thread)).toContain("Saved TEST_KEY on this computer.");
  expect(JSON.stringify(thread)).not.toContain(VALUE);
  const attached = await client.callTool({ name: "send_message", arguments: { ...AGENT, project_path: root, body: "Attach sample.", attachments: [saved] } });
  expect(attached.isError).toBe(true);
  expect(JSON.stringify(attached)).not.toContain(VALUE);

  writeFileSync(join(root, "ordinary.txt"), "ordinary file");
  const scope = { thread: sent.thread_id, message: sent.message_id };
  const ordinary = new URLSearchParams({ ...scope, path: "ordinary.txt" });
  const view = await fetch(`${origin}/api/inbox/open-in/file/view?${ordinary}`);
  expect(await view.json()).toMatchObject({ found: true, contents: "ordinary file" });
  const hover = await fetch(`${origin}/api/inbox/open-in/file/code?${ordinary}`);
  expect(hover.status).toBe(409);
  expect(await hover.json()).toMatchObject({ code: "code_review_off" });

  const legacy = new URLSearchParams({ ...scope, path: "data/inbox/secrets/old-item.txt" });
  const legacyView = await fetch(`${origin}/api/inbox/open-in/file/view?${legacy}`);
  const legacyFile = await legacyView.json();
  expect(legacyFile).toMatchObject({ found: false, reason: "refused" });
  expect(JSON.stringify(legacyFile)).not.toContain(VALUE);
  const image = `<svg xmlns="http://www.w3.org/2000/svg"><title>${VALUE}</title></svg>`;
  writeFileSync(join(root, "ordinary.svg"), image);
  writeFileSync(join(vault, "old-item.svg"), image);
  const ordinaryImage = new URLSearchParams({ ...scope, path: "ordinary.svg" });
  const ordinaryRaw = await fetch(`${origin}/api/inbox/open-in/file/raw?${ordinaryImage}`);
  expect(ordinaryRaw.status).toBe(200);
  expect(await ordinaryRaw.text()).toBe(image);
  const legacyImage = new URLSearchParams({ ...scope, path: "data/inbox/secrets/old-item.svg" });
  const legacyRaw = await fetch(`${origin}/api/inbox/open-in/file/raw?${legacyImage}`);
  expect(legacyRaw.status).toBe(404);
  expect(await legacyRaw.text()).not.toContain(VALUE);
  expect(existsSync(marker)).toBe(false);
  expect(readFileSync(saved, "utf8")).toBe(VALUE);
});
