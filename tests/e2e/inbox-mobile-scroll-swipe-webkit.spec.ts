/** Phone headers scroll their own view to the top. A reader swipe steps through the merged Inbox list. */
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { SimAgent, scratchProject } from '../../scripts/inbox-sim';
import { inboxScratch, rememberInboxOf, removeInboxScratch, scratchEnv } from './inbox-scratch';
import { devices, expect, test, type Locator, type Page } from './inbox-test';

const binary = resolve(process.env.PLANNOTATOR_E2E_BINARY ?? '.local/plannotator');
const { defaultBrowserType: _browser, ...phone } = devices['iPhone 15'];
test.use({ ...phone });

async function start(name: string) {
  const root = inboxScratch('inbox-mobile-scroll-swipe-');
  const env = { ...process.env, ...scratchEnv(root), PLANNOTATOR_MACHINE_NAME: name, PLANNOTATOR_INBOX_CONNECT: '0' };
  const cli = (...args: string[]) => {
    const run = spawnSync(binary, ['inbox', ...args], { cwd: root, env, encoding: 'utf8', timeout: 60_000 });
    expect(run.status, run.stderr || run.error?.message).toBe(0);
    return run.stdout.trim();
  };
  const url = cli('--background').replace(/\/$/, '');
  rememberInboxOf(env.PLANNOTATOR_DATA_DIR);
  const agent = await SimAgent.connect({ binary, env, name: 'Claude Code', host: 'claude-code', cwd: root });
  return { url, cli, agent, project: scratchProject(join(root, 'src'), 'docs-site') };
}

async function swipe(body: Locator, dx: number): Promise<void> {
  await body.evaluate((target, dx) => {
    for (const [type, x] of [['touchstart', 180], ['touchmove', 180 + dx / 2], ['touchend', 180 + dx]] as const) {
      const point = { identifier: 1, clientX: x, clientY: 160, target };
      const event = new Event(type, { bubbles: true, composed: true });
      Object.defineProperties(event, {
        touches: { value: type === 'touchend' ? [] : [point] },
        changedTouches: { value: [point] },
      });
      target.dispatchEvent(event);
    }
  }, dx);
}

const topOf = (view: Locator) => view.evaluate((el) => el.scrollTop);

async function proveScrollTop(page: Page, view: Locator) {
  const header = page.getByRole('button', { name: 'Scroll to top' });
  await expect(header).toBeVisible();
  const before = await header.boundingBox();
  await view.evaluate((el) => { el.scrollTop = 240; });
  await expect.poll(() => topOf(view)).toBeGreaterThan(100);
  expect((await header.boundingBox())?.y).toBe(before?.y);
  // The phone keeps its own scroll box in each view, so the document stays at rest.
  expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
  await header.tap();
  await expect.poll(() => topOf(view), { timeout: 3000 }).toBe(0);
}

test('iPhone list and reader scroll to top, and swipes open local and linked threads in order', async ({ page }) => {
  const agents: SimAgent[] = [];
  try {
    const local = await start('Studio');
    agents.push(local.agent);
    const linked = await start('Laptop');
    agents.push(linked.agent);
    local.cli('link', linked.cli('link', '--offer'), '--address', linked.url, '--back', local.url);

    const message = Array.from({ length: 24 }, (_, i) => `Paragraph ${i + 1}. The team checked the navigation, the headings, and the links in this section.`).join('\n\n');
    for (let i = 0; i < 24; i++) {
      const machine = i % 2 === 0 ? local : linked;
      const subject = `Documentation check ${i + 1}`;
      const body = `${i >= 20 ? message : 'Links and headings reviewed.'}\n\n:::question\nApprove the updates?\n- Yes\n- No\n:::`;
      await machine.agent.send({ project_path: machine.project, subject, body });
    }

    const list = page.locator('#ib-list .ib-lbody');
    const rows = list.locator('[data-thread-id]');
    const reader = page.locator('section.ib-pane[data-thread-id]');
    const body = reader.locator('.ib-pbody:not([hidden])');
    const proofDir = process.env.PLANNOTATOR_E2E_PROOF_DIR;
    for (const machine of [local, linked]) {
      await page.goto(machine.url);
      await expect(rows.filter({ hasText: 'Documentation check 24' })).toBeVisible();
      await expect(rows.filter({ hasText: 'Documentation check 23' })).toBeVisible();
      await proveScrollTop(page, list);
      if (proofDir && machine === local) await page.screenshot({ path: join(proofDir, 'inbox-mobile-list.png') });

      const first = await rows.nth(0).getAttribute('data-thread-id');
      const second = await rows.nth(1).getAttribute('data-thread-id');
      await expect(rows.nth(0)).toContainText('Documentation check 24');
      await expect(rows.nth(1)).toContainText('Documentation check 23');
      await rows.nth(0).tap();
      await expect(reader).toHaveAttribute('data-thread-id', first!);
      await proveScrollTop(page, body);
      if (proofDir && machine === local) await page.screenshot({ path: join(proofDir, 'inbox-mobile-reader.png') });
      const firstUrl = page.url();

      await swipe(body, 100);
      expect(page.url()).toBe(firstUrl);
      await swipe(body, -100);
      await expect(reader).toHaveAttribute('data-thread-id', second!);
      const secondUrl = page.url();
      await page.goBack();
      await expect(page).toHaveURL(firstUrl);
      await expect(reader).toHaveAttribute('data-thread-id', first!);
      await page.goForward();
      await expect(page).toHaveURL(secondUrl);
      await expect(reader).toHaveAttribute('data-thread-id', second!);
      await swipe(body, 100);
      await expect(reader).toHaveAttribute('data-thread-id', first!);
      await expect(page).toHaveURL(firstUrl);
      await page.goBack();
      await expect(page).toHaveURL(secondUrl);
      await expect(reader).toHaveAttribute('data-thread-id', second!);
      await page.goForward();
      await expect(page).toHaveURL(firstUrl);
      await expect(reader).toHaveAttribute('data-thread-id', first!);
    }
  } finally {
    try {
      await Promise.allSettled(agents.map((agent) => agent.close()));
    } finally {
      await removeInboxScratch();
    }
  }
});
