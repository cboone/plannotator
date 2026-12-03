/** Inbox message annotations refuse rendered HTML targets. */
import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InboxStore } from './store';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const ID = '0123456789abcdef0123456789abcdef';
const CHART = ['Signups by plan:', '', '```html', '<svg><rect id="pro-3"/></svg>', '```'].join('\n');

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'plannotator-inbox-html-block-comments-'));
  roots.push(dir);
  const store = InboxStore.open(dir);
  const project = store.ensureProject({ name: 'site', root: '/work/site' });
  const claude = { kind: 'agent' as const, host: 'claude-code', session: 'ses_claude', name: 'Claude Code' };
  const message = store.sendMessage({ project_id: project.id, author: claude, body: CHART, idempotency_key: 'm1' }).message;
  return { store, message };
}

const pin = (extra: Record<string, unknown> = {}) => ({
  id: 'html-ann-abc-1',
  blockId: 'block-1',
  startOffset: 0,
  endOffset: 0,
  type: 'COMMENT',
  text: 'Label this dip.',
  originalText: 'Pro, W3',
  createdA: 1,
  htmlBlockAnchor: { v: 1, index: 1, id: ID, sourceLine: [3, 5] },
  htmlAnchor: { selector: '#pro-3', tagName: 'rect', text: '' },
  elementContext: { tag: 'rect', outline: '<rect id="pro-3">', path: 'svg > rect' },
  ...extra,
});

test('a rendered HTML comment is refused, while the message can still take a text comment', () => {
  const { store, message } = setup();
  expect(() => store.saveMessageAnnotation(message.id, pin())).toThrow(/htmlBlockAnchor/);
  const { htmlBlockAnchor, htmlAnchor, elementContext, ...text } = pin();
  expect(() => store.saveMessageAnnotation(message.id, { ...text, htmlAnchor })).toThrow(/htmlAnchor/);
  expect(() => store.saveMessageAnnotation(message.id, { ...text, elementContext })).toThrow(/elementContext/);
  expect(store.saveMessageAnnotation(message.id, text).annotation.text).toBe(text.text);
});
