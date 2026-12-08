/** Shift+P in the real window, with local and linked Inbox responses stubbed at fetch. */
import { expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { InboxListRow, InboxMessageWire, InboxProject } from '@plannotator/core/inbox-types';
import type { ListModel, MachineView, ThreadModel } from './api';

const hasDom = typeof document !== 'undefined';
const { InboxApp } = (hasDom ? await import('./App') : {}) as typeof import('./App');
const { resetPageSessionForTests } = await import('./api');
const { resetMachineRoutes } = await import('./inboxUrl');

const AT = '2026-12-07T10:00:00.000Z';
const LOCAL = `ibx_${'0'.repeat(25)}A`;
const LINKED = `ibx_${'0'.repeat(25)}B`;
const ID = `msg_${'0'.repeat(25)}C`;
const PROJECT: InboxProject = { id: 'prj_shortcut', key: 'shortcut', name: 'Shortcut', root: '/work/shortcut', created_at: AT };
const MESSAGE: InboxMessageWire = {
  id: ID, project_id: PROJECT.id, thread_id: ID, reply_to: null,
  author: { kind: 'agent', host: 'claude-code', session: 'ses_shortcut', name: null },
  subject: 'Priority shortcut test', body: 'An Inbox thread.', created_at: AT, resolved_at: null, idempotency_key: null,
};

function machine(id: string, self: boolean): MachineView {
  return { id, self, name: id === LOCAL ? 'Studio' : 'Mini', state: 'online', marks: ['priority'], since: AT, reason: null, version: '0.29.23', address: null, both_ways: true, waiting: 0 };
}

function press(target: Element, key = 'P') {
  const event = new KeyboardEvent('keydown', { key, code: key === '?' ? 'Slash' : 'KeyP', shiftKey: true, bubbles: true, cancelable: true });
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

for (const view of ['list', 'thread'] as const) {
  for (const location of ['local', 'linked', 'older'] as const) {
    test.skipIf(!hasDom)(`Shift+P in the ${view}: ${location} thread`, async () => {
      const remote = location === 'linked';
      // Exercise the link in each direction across the two views.
      const self = remote && view === 'thread' ? LINKED : LOCAL;
      const owner = self === LOCAL ? LINKED : LOCAL;
      const route = `/api/inbox${remote ? `/m/${owner}` : ''}/threads/${ID}`;
      const session = 'srv_priority_shortcut';
      let priority: InboxListRow['priority'] = null;
      const writes: { path: string; on: boolean }[] = [];
      const row = (): InboxListRow => ({
        thread_id: ID, project_id: PROJECT.id, project: PROJECT, subject: MESSAGE.subject, thread_name: null,
        author: MESSAGE.author, created_at: AT, last_at: AT, last_author: 'agent', message_count: 1, resolved_at: null,
        questions: { open: 0, picked: 0, stopped: false, holds_up: [], prompt: null }, waiting_on_person: false,
        section: 'new', unread: true, answered_not_sent: false, waiting_since: null, unseen: 1, sent: null, guide: false,
        ...(remote ? { machine: owner } : {}), ...(location === 'older' ? {} : { priority }),
      });
      const savedFetch = globalThis.fetch;
      const savedStream = globalThis.EventSource;
      const savedHash = window.location.hash;
      resetPageSessionForTests();
      window.location.hash = '';
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input).split('?')[0]!;
        if (path.endsWith('/priority') && init?.method === 'POST') {
          const { priority: on } = JSON.parse(String(init.body)) as { priority: boolean };
          writes.push({ path, on });
          const before = { at: priority?.at ?? null, off_at: null };
          priority = on ? { at: AT, person: true, ask: null } : null;
          return Response.json({ before });
        }
        if (path === '/api/inbox/threads') return Response.json({
          serverSession: session, version: '0.29.23', cursor: writes.length, update: null, notice: null,
          projects: [{ ...PROJECT, threads: 1, unread: 1 }], project: null, sections: [{ id: 'new', label: 'New', threads: [row()] }],
          self, machines: [machine(self, true), ...(remote ? [machine(owner, false)] : [])],
        } satisfies ListModel);
        if (path === route) return Response.json({
          serverSession: session, cursor: writes.length, row: row(),
          thread: { thread_id: ID, project: PROJECT, subject: MESSAGE.subject, thread_name: null, resolved_at: null, messages: [MESSAGE] },
        } satisfies ThreadModel);
        if (path === `${route}/attachments`) return Response.json({ serverSession: session, attachments: [], annotations: [] });
        if (path === `${route}/seen`) return Response.json({ thread: row() });
        return Response.json({}, { status: 404 });
      }) as typeof fetch;
      globalThis.EventSource = class extends EventTarget { close() {} } as unknown as typeof EventSource;
      const host = document.body.appendChild(document.createElement('div'));
      const root = createRoot(host);
      const listRow = () => host.querySelector<HTMLButtonElement>(`.ib-listcol [data-thread-id="${ID}"]`);
      const inPriority = () => listRow()?.closest('[data-section-id]')?.getAttribute('data-section-id') === 'priority';
      try {
        act(() => root.render(<InboxApp />));
        await until(() => !!listRow(), 'the thread row');
        expect(press(document.body)).toBe(false);
        expect(writes).toEqual([]);
        if (view === 'thread') {
          act(() => listRow()!.click());
          await until(() => !!host.querySelector('section.ib-pane h2.ib-subject'), 'the open thread');
        }
        const target = () => {
          const element = view === 'list' ? listRow()! : host.querySelector<HTMLElement>('section.ib-pane h2.ib-subject')!;
          act(() => element.focus());
          return element;
        };
        const input = target().parentElement!.appendChild(document.createElement('input'));
        act(() => input.focus());
        expect(press(input)).toBe(false);
        input.remove();
        expect(writes).toEqual([]);
        if (location === 'older') {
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
        act(() => root.unmount());
        host.remove();
        window.location.hash = savedHash;
        globalThis.EventSource = savedStream;
        globalThis.fetch = savedFetch;
        resetPageSessionForTests();
        resetMachineRoutes();
      }
    });
  }
}
