/** Shift+P in the real window, with local and linked Inbox responses stubbed at fetch. */
import { expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { InboxListRow, InboxMessageWire, InboxProject } from '@plannotator/core/inbox-types';
import type { ListModel, MachineView, ThreadModel } from './api';
import { setSingleKeys, shortcutPrefs } from './shortcuts/prefs';

const hasDom = typeof document !== 'undefined';
const { InboxApp } = (hasDom ? await import('./App') : {}) as typeof import('./App');
const { resetPageSessionForTests } = await import('./api');
const { resetMachineRoutes } = await import('./inboxUrl');

const AT = '2026-12-07T10:00:00.000Z';
const LOCAL = `ibx_${'0'.repeat(25)}A`;
const LINKED = `ibx_${'0'.repeat(25)}B`;
const ID = `msg_${'0'.repeat(25)}C`;
const OTHER = `msg_${'0'.repeat(25)}D`;
const PROJECT: InboxProject = { id: 'prj_shortcut', key: 'shortcut', name: 'Shortcut', root: '/work/shortcut', created_at: AT };
const MESSAGE: InboxMessageWire = {
  id: ID, project_id: PROJECT.id, thread_id: ID, reply_to: null,
  author: { kind: 'agent', host: 'claude-code', session: 'ses_shortcut', name: null },
  subject: 'Priority shortcut test', body: 'An Inbox thread.', created_at: AT, resolved_at: null, idempotency_key: null,
};

function machine(id: string, self: boolean, takesPriority = true): MachineView {
  return { id, self, name: id === LOCAL ? 'Studio' : 'Mini', state: 'online', marks: takesPriority ? ['priority'] : [], since: AT, reason: null, version: '0.29.23', address: null, both_ways: true, waiting: 0 };
}

function press(target: EventTarget, key = 'P', options?: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { key, code: key === '?' ? 'Slash' : `Key${key}`, shiftKey: true, bubbles: true, cancelable: true, ...options });
  act(() => { target.dispatchEvent(event); });
  return event.defaultPrevented;
}

async function until(check: () => boolean, what: string) {
  for (let i = 0; i < 80; i++) {
    if (check()) return;
    await act(async () => { await Bun.sleep(20); });
  }
  throw new Error(`Timed out waiting for ${what}`);
}

type Location = 'local' | 'linked' | 'older' | 'linked without Priority';

function shortcutWindow({ location = 'local', open, reverseLink = false, hash = '', archived = false, returned = false }: {
  location?: Location; open?: string; reverseLink?: boolean; hash?: string; archived?: boolean; returned?: boolean;
}) {
  const remote = location.startsWith('linked');
  const takesPriority = location !== 'linked without Priority';
  const hasOther = open === OTHER;
  const self = remote && reverseLink ? LINKED : LOCAL;
  const owner = self === LOCAL ? LINKED : LOCAL;
  const route = `/api/inbox${remote ? `/m/${owner}` : ''}/threads/${ID}`;
  const session = 'srv_priority_shortcut';
  let priority: InboxListRow['priority'] = null;
  const writes: { path: string; on: boolean }[] = [];
  const archives: string[] = [];
  const row = (id = ID): InboxListRow => ({
    thread_id: id, project_id: PROJECT.id, project: PROJECT, subject: id === OTHER ? 'Thread beside the list' : MESSAGE.subject, thread_name: null,
    author: MESSAGE.author, created_at: AT, last_at: AT, last_author: 'agent', message_count: 1,
    resolved_at: (archived && id === open) || (returned && id === ID) ? AT : null,
    ...(returned && id === ID ? { back_from_archive: true } : {}),
    questions: { open: 0, picked: 0, stopped: false, holds_up: [], prompt: null }, waiting_on_person: false,
    section: 'new', unread: true, answered_not_sent: false, waiting_since: null, unseen: 1, sent: null, guide: false,
    ...(remote && id === ID ? { machine: owner } : {}), ...(location === 'older' ? {} : { priority: id === ID ? priority : null }),
  });
  const savedFetch = globalThis.fetch;
  const savedStream = globalThis.EventSource;
  const savedHash = window.location.hash;
  resetPageSessionForTests();
  window.location.hash = hash;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).split('?')[0]!;
    if (path.endsWith('/priority') && init?.method === 'POST') {
      const { priority: on } = JSON.parse(String(init.body)) as { priority: boolean };
      writes.push({ path, on });
      const before = { at: priority?.at ?? null, off_at: null };
      priority = on ? { at: AT, person: true, ask: null } : null;
      return Response.json({ before });
    }
    if (path.endsWith('/resolve') && init?.method === 'POST') {
      archives.push(path);
      return Response.json({});
    }
    if (path === '/api/inbox/threads') return Response.json({
      serverSession: session, version: '0.29.23', cursor: writes.length, update: null, notice: null,
      projects: [{ ...PROJECT, threads: hasOther ? 2 : 1, unread: 1 }], project: null,
      sections: [{ id: 'new', label: 'New', threads: [row(), ...(hasOther ? [row(OTHER)] : [])] }],
      self, machines: [machine(self, true), ...(remote ? [machine(owner, false, takesPriority)] : [])],
    } satisfies ListModel);
    const id = path.startsWith(`/api/inbox/threads/${OTHER}`) ? OTHER : ID;
    if (path === route || path === `/api/inbox/threads/${OTHER}`) return Response.json({
      serverSession: session, cursor: writes.length, row: row(id),
      thread: { thread_id: id, project: PROJECT, subject: row(id).subject, thread_name: null, resolved_at: row(id).resolved_at, messages: [{ ...MESSAGE, id, thread_id: id }] },
    } satisfies ThreadModel);
    if (path.endsWith('/attachments')) return Response.json({ serverSession: session, attachments: [], annotations: [] });
    if (path.endsWith('/seen')) return Response.json({ thread: row(id) });
    return Response.json({}, { status: 404 });
  }) as typeof fetch;
  globalThis.EventSource = class extends EventTarget { close() {} } as unknown as typeof EventSource;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const listRow = (id = ID) => host.querySelector<HTMLButtonElement>(`#ib-list [data-thread-id="${id}"]`);
  const inPriority = () => listRow()?.closest('[data-section-id]')?.getAttribute('data-section-id') === 'priority';
  const heading = () => host.querySelector<HTMLElement>('section.ib-pane h2.ib-subject');
  const mount = async () => {
    act(() => root.render(<InboxApp />));
    if (!hash) {
      await until(() => !!listRow(), 'the thread row');
      if (open) act(() => listRow(open)!.click());
    }
    if (open) await until(() => !!heading(), 'the open thread');
  };
  const close = () => {
    act(() => root.unmount());
    host.remove();
    window.location.hash = savedHash;
    globalThis.EventSource = savedStream;
    globalThis.fetch = savedFetch;
    resetPageSessionForTests();
    resetMachineRoutes();
  };
  return { host, listRow, heading, inPriority, mount, close, route, writes, archives };
}

for (const view of ['list', 'thread'] as const) {
  for (const location of ['local', 'linked', 'older', 'linked without Priority'] as const) {
    test.skipIf(!hasDom)(`Shift+P in the ${view}: ${location} thread`, async () => {
      const remote = location.startsWith('linked');
      const open = view === 'thread' ? ID : remote ? OTHER : undefined;
      const { listRow, heading, inPriority, mount, close, route, writes, host } = shortcutWindow({ location, open, reverseLink: view === 'thread' });
      try {
        await mount();
        if (!open) {
          expect(press(document.body)).toBe(false);
          expect(writes).toEqual([]);
        }
        const target = () => {
          const element = view === 'list' ? listRow()! : heading()!;
          act(() => element.focus());
          return element;
        };
        const input = target().parentElement!.appendChild(document.createElement('input'));
        act(() => input.focus());
        expect(press(input)).toBe(false);
        input.remove();
        expect(writes).toEqual([]);
        if (location === 'older' || location === 'linked without Priority') {
          expect(press(target())).toBe(false);
          expect(writes).toEqual([]);
          return;
        }
        press(target());
        expect(writes).toEqual([{ path: `${route}/priority`, on: true }]);
        await until(inPriority, 'the thread in Priority');
        expect(host.querySelector('[data-toast-undo]') !== null).toBe(true);
        press(target());
        expect(writes).toEqual([{ path: `${route}/priority`, on: true }, { path: `${route}/priority`, on: false }]);
        await until(() => !!listRow() && !inPriority(), 'the thread back from Priority');
        if (view === 'list' && !remote) {
          press(target(), '?');
          const help = host.querySelector('[data-map-row="inbox-list.priority"]');
          expect(help?.textContent).toContain('Add to or remove from Priority');
          expect(help?.querySelector('dd')?.textContent).toMatch(/(?:Shift|⇧)\s*\+?\s*P/);
        }
      } finally {
        close();
      }
    });
  }
}

const button = '<button data-focus>Control</button>';
const draftLauncher = '<button data-focus data-rf-launcher>Minimized draft</button>';
const sideChatLauncher = '<button data-focus data-side-chat-corner data-chat-launcher>Side chat</button>';
const parityCases: readonly {
  name: string;
  target?: 'row' | 'heading' | 'body' | 'window';
  markup?: string;
  open?: boolean;
  hash?: string;
  archived?: boolean;
  returned?: boolean;
  mouseFocus?: boolean;
  options?: KeyboardEventInit;
  disabled?: boolean;
  expected?: string;
}[] = [
  { name: 'keyboard-selected list row', target: 'row', expected: ID },
  { name: 'list row with no open thread', target: 'row', open: false, expected: ID },
  { name: 'list row returned from Archive', target: 'row', returned: true },
  { name: 'mouse-focused list row', target: 'row', mouseFocus: true, expected: OTHER },
  { name: 'row hover action', markup: `<div class="ib-listcol"><div data-row="${ID}">${button}</div></div>`, expected: ID },
  { name: 'open thread', target: 'heading', expected: OTHER },
  { name: 'archived open thread', target: 'heading', archived: true },
  { name: 'thread artifacts', markup: `<section class="ib-pane"><div role="grid">${button}</div></section>`, expected: OTHER },
  { name: 'body with no selection', target: 'body', open: false },
  { name: 'body with an open thread', target: 'body', expected: OTHER },
  { name: 'non-element target', target: 'window', expected: OTHER },
  { name: 'sidebar or list header control', markup: `<div class="ib-listcol">${button}</div>`, expected: OTHER },
  { name: 'reviewed pull request with a known thread', markup: `<div class="ib-listcol"><button data-focus data-reviews-kind="reviewed" data-row="${ID}">PR</button></div>`, expected: ID },
  { name: 'reviewed pull request with an unknown thread', markup: `<div class="ib-listcol"><button data-focus data-reviews-kind="reviewed" data-row="msg_unknown">PR</button></div>` },
  { name: 'listed pull request without a thread', markup: '<div class="ib-listcol"><button data-focus data-reviews-kind="listed">PR</button></div>', expected: OTHER },
  { name: 'text input', markup: '<input data-focus>' },
  { name: 'reply textarea', markup: '<textarea data-focus></textarea>' },
  { name: 'select field', markup: '<select data-focus><option>Option</option></select>' },
  { name: 'contenteditable descendant', markup: '<div contenteditable="true"><span data-focus tabindex="0">Draft</span></div>' },
  { name: 'non-editable input', markup: '<input data-focus type="checkbox">', expected: OTHER },
  { name: 'desktop floating panel control', markup: `<div data-popover-layer>${button}</div>`, expected: OTHER },
  { name: 'floating panel dialog control', markup: `<div role="dialog" data-popover-layer>${button}</div>` },
  { name: 'minimized draft launcher', markup: draftLauncher, expected: OTHER },
  { name: 'Side chat launcher', markup: sideChatLauncher, expected: OTHER },
  { name: 'minimized draft launcher under a dialog', markup: `<dialog open></dialog>${draftLauncher}` },
  { name: 'native dialog', markup: `<dialog open>${button}</dialog>` },
  { name: 'alert dialog', markup: `<div role="alertdialog">${button}</div>` },
  { name: 'menu', markup: `<div role="menu">${button}</div>` },
  { name: 'listbox', markup: `<div role="listbox">${button}</div>` },
  { name: 'file viewer', markup: `<div class="ib-view">${button}</div>` },
  { name: 'thread beside a file', target: 'heading', hash: `#thread=${OTHER}&file=att_mock`, expected: OTHER },
  { name: 'launcher outside the thread and list beside a file', markup: draftLauncher, hash: `#thread=${OTHER}&file=att_mock` },
  { name: 'guided review', target: 'heading', hash: `#thread=${OTHER}&guide=msg_guide` },
  { name: 'outside the Inbox page', markup: button, open: false, hash: '#settings' },
  { name: 'file iframe', markup: '<iframe data-focus></iframe>' },
  { name: 'step guard', markup: `<div data-step-guard>${button}</div>` },
  { name: 'image annotator over the focused control', markup: `<div class="pn-visible-viewport-overlay"><div data-pn-image-annotator-stage></div></div>${button}` },
  { name: 'message selection toolbar', markup: `<div data-pn-annotation-toolbar-row></div>${button}` },
  { name: 'quick label picker', markup: `<div data-quick-label-picker></div>${button}` },
  { name: 'already handled key', markup: '<button data-focus data-key-handled>Control</button>' },
  { name: 'key repeat', target: 'heading', options: { repeat: true } },
  { name: 'IME composition', target: 'heading', options: { isComposing: true } },
  { name: 'extra modifier', target: 'heading', options: { ctrlKey: true } },
  { name: 'single-key shortcuts disabled', target: 'heading', disabled: true },
];

for (const entry of parityCases) {
  test.skipIf(!hasDom)(`Archive and Priority choose the same target: ${entry.name}`, async () => {
    const inbox = shortcutWindow({ open: entry.open === false ? undefined : OTHER, hash: entry.hash, archived: entry.archived, returned: entry.returned });
    const singleKeys = shortcutPrefs().singleKeys;
    try {
      await inbox.mount();
      const fixture = inbox.host.appendChild(document.createElement('div'));
      fixture.innerHTML = entry.markup ?? '';
      const toolbar = fixture.querySelector('[data-pn-annotation-toolbar-row], [data-quick-label-picker]');
      if (toolbar) {
        Object.defineProperty(toolbar, 'getClientRects', { value: () => [toolbar.getBoundingClientRect()] });
      }
      fixture.querySelector('[data-key-handled]')?.addEventListener('keydown', (event) => event.preventDefault());
      const target = entry.target === 'row' ? inbox.listRow()! : entry.target === 'heading' ? inbox.heading()!
        : entry.target === 'body' ? document.body : entry.target === 'window' ? document.defaultView!
        : fixture.querySelector<HTMLElement>('[data-focus]')!;
      if (target instanceof HTMLElement) act(() => target.focus());
      if (entry.mouseFocus && target instanceof HTMLElement) {
        const matches = target.matches.bind(target);
        Object.defineProperty(target, 'matches', { value: (selector: string) => selector !== ':focus-visible' && matches(selector) });
      }
      if (entry.disabled) act(() => setSingleKeys(false));
      const priorityHandled = press(target, 'P', entry.options);
      let archiveHandled = false;
      await act(async () => { archiveHandled = press(target, 'E', entry.options); });
      const priorityTargets = inbox.writes.map(({ path }) => path.split('/').at(-2));
      const archiveTargets = inbox.archives.map((path) => path.split('/').at(-2));
      expect(priorityTargets).toEqual(archiveTargets);
      expect(priorityHandled).toBe(archiveHandled);
      expect(archiveTargets).toEqual(entry.expected ? [entry.expected] : []);
    } finally {
      if (entry.disabled) act(() => setSingleKeys(singleKeys));
      inbox.close();
    }
  });
}
