/** HTML artifacts open as source from the grid and Wall. */
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { InboxMessageWire } from '@plannotator/core/inbox-types';
import { expectFocusOn } from '../../tests/helpers/focus';

const hasDom = typeof document !== 'undefined';
const { ArtifactsView, HtmlArtifactOpen } = (hasDom ? await import('./components/ArtifactsView') : {}) as typeof import('./components/ArtifactsView');
const { threadArtifacts } = (hasDom ? await import('./artifacts') : {}) as typeof import('./artifacts');
const { openHtmlArtifact, resetHtmlArtifactOpenForTest } = (hasDom ? await import('./htmlArtifactOpen') : {}) as typeof import('./htmlArtifactOpen');
const { resetArtifactPinsForTest } = (hasDom ? await import('./artifactPins') : {}) as typeof import('./artifactPins');

const THREAD = 'msg_01M6XV5A40WH334FPF7KQQH5S5';
const TIDES = '<h2>Harbor · tide table</h2><table><tr><td>06:12</td></tr></table>';
const BERTHS = '<div id="chart"></div><script src="https://cdn.example/chart.js"></script>';
const BODY = ['Charlie Dunn asked for the Thursday plan.', '', '```html', TIDES, '```', '', 'Bob Tully checks the berths:', '', '```html', BERTHS, '```'].join('\n');

function message(): InboxMessageWire {
  return {
    id: THREAD,
    thread_id: THREAD,
    project_id: 'prj_01M6XV5A40WH334FPF7KQQH5S6',
    author: { kind: 'agent', host: 'claude-code', session: 'ses_harbor', name: 'Claude Code' },
    body: BODY,
    created_at: '2026-11-25T09:00:00.000Z',
  } as unknown as InboxMessageWire;
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let savedFetch: typeof fetch;
let embedRequests: string[] = [];
let restoreObserver: (() => void) | null = null;

beforeEach(() => {
  if (!hasDom) return;
  embedRequests = [];
  resetHtmlArtifactOpenForTest();
  const observer = (globalThis as Record<string, unknown>).IntersectionObserver;
  delete (globalThis as Record<string, unknown>).IntersectionObserver;
  restoreObserver = () => {
    (globalThis as Record<string, unknown>).IntersectionObserver = observer;
  };
  savedFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/inbox/embed')) embedRequests.push(url);
    if (url.startsWith('/api/inbox/artifact-pins')) return new Response(JSON.stringify({ pins: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
});

afterEach(async () => {
  if (!hasDom) return;
  if (root) await act(async () => root!.unmount());
  root = null;
  host?.remove();
  host = null;
  globalThis.fetch = savedFetch;
  restoreObserver?.();
  restoreObserver = null;
  resetArtifactPinsForTest();
  resetHtmlArtifactOpenForTest();
  document.body.innerHTML = '';
});

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function mount(): Promise<void> {
  const messages = [message()];
  host = document.createElement('div');
  host.className = 'pn-inbox';
  document.body.append(host);
  await act(async () => {
    root = createRoot(host!);
    root.render(
      <>
        <ArtifactsView threadId={THREAD} artifacts={threadArtifacts(messages, [], [])} annotationCounts={new Map()} openId={null} onOpen={() => {}} onOpenGuide={() => {}} />
        <HtmlArtifactOpen threadId={THREAD} messages={messages} />
      </>,
    );
  });
  await settle();
}

const tiles = () => [...document.querySelectorAll<HTMLElement>('[data-artifacts-view] [data-artifact-tile]')];
const opened = () => document.querySelector<HTMLElement>('[data-html-artifact-source]');

test('the grid opens HTML as source without frames or a rendered comment button', async () => {
  if (!hasDom) return;
  await mount();
  expect(tiles().map((tile) => tile.getAttribute('data-artifact-kind'))).toEqual(['html-block', 'html-block']);
  expect(tiles()[0]!.textContent).toContain('Harbor · tide table');
  expect(tiles()[1]!.textContent).toContain('HTML block');
  for (const tile of tiles()) expect(tile.textContent).toContain('in text');
  expect(document.querySelectorAll('[data-artifacts-view] iframe')).toHaveLength(0);

  tiles()[1]!.focus();
  await act(async () => tiles()[1]!.click());
  await settle();
  const dialog = opened();
  expect(dialog).not.toBeNull();
  expect(dialog!.querySelector('code')?.textContent).toBe(BERTHS);
  expect(dialog!.querySelector('iframe, [data-html-embed-annotate]')).toBeNull();
  expect(document.querySelector('[data-attachment-pane]')).toBeNull();
  expect(embedRequests).toEqual([]);

  // Closed: focus is back on the tile it was opened from.
  await act(async () => dialog!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click());
  await settle();
  expect(opened()).toBeNull();
  expectFocusOn(tiles()[1], 'the tile it was opened from');
});

test('opened from the Wall, closing goes back to the Wall; a block not in the thread opens nothing', async () => {
  if (!hasDom) return;
  window.location.hash = '#artifacts';
  const key = threadArtifacts([message()], [], []).find((artifact) => artifact.type === 'html')!;
  openHtmlArtifact(THREAD, key.type === 'html' ? key.key : '', { fromWall: true });
  window.location.hash = `#thread=${THREAD}&msg=${THREAD}`;
  await mount();
  expect(opened()).not.toBeNull();
  await act(async () => opened()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click());
  await settle();
  expect(opened()).toBeNull();
  expect(window.location.hash).toBe('#artifacts');

  await act(async () => openHtmlArtifact(THREAD, `html:${THREAD}:ffffffffffffffff`));
  await settle();
  expect(opened()).toBeNull();
});
