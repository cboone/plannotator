import { expect, test } from "bun:test";
import { readSource, windowRoutesFromCode } from "../packages/server/inbox-window-routes";
import { inboxOwnSecretRefusal } from "../packages/shared/inbox/own-secrets";

test("the Inbox window has no Run or Secret route", () => {
  const { routes } = windowRoutesFromCode();
  expect(routes).toContain("/api/inbox/health");
  expect(routes).not.toContain("/api/inbox/messages/:id/run");
  expect(routes).not.toContain("/api/inbox/messages/:id/secret");
});

test("the Inbox window has no rendered HTML comment page route", () => {
  const { routes, families } = windowRoutesFromCode();
  expect(routes).toContain("/api/inbox/health");
  expect([...routes, ...families].filter((route) => route.startsWith("/api/inbox/embed-pages"))).toEqual([]);
});

test("legacy file vault values remain guarded", () => {
  const root = "/test/plannotator-data";
  expect(inboxOwnSecretRefusal(`${root}/inbox/secrets/sample`, [root], "linux")).not.toBeNull();
  expect(inboxOwnSecretRefusal(`${root}/inbox/secrets.json`, [root], "linux")).not.toBeNull();
  expect(inboxOwnSecretRefusal(`${root}/inbox/sample.txt`, [root], "linux")).toBeNull();
});

test("agent instructions omit the removed blocks", () => {
  for (const file of [
    "apps/hook/hooks/mod/inbox-default-tools.ts",
    "apps/hook/server/inbox-help.ts",
    "apps/marketing/src/lib/llms.ts",
    "packages/server/inbox-mcp.ts",
  ]) {
    const guidance = readSource(file);
    expect(guidance).toContain("inbox");
    expect(guidance).not.toMatch(/:::(?:run|secret)\b|INBOX_RUN_(?:GUIDE|TOOL_TEXT)/);
  }
});
