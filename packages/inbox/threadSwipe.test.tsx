import { afterEach, expect, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { listStep } from './threadStep';
import { useThreadSwipe } from './threadSwipe';

const domTest = typeof document === 'undefined' ? test.skip : test;
let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function Screen({ children, current, open }: {
  children: ReactNode; current: string; open: (id: string) => void;
}) {
  const swipe = useThreadSwipe(current, (direction) => {
    const step = listStep(document.querySelector('#test-list')!, current, direction);
    if (step && 'to' in step) open(step.to);
  });
  return (
    <main {...swipe}>
      <div id="test-list">
        {['first', 'middle', 'last'].map((id) => <div key={id} data-thread-id={id} />)}
      </div>
      <section className="ib-pane" data-thread-id={current}>
        {children}
      </section>
    </main>
  );
}

function draw(children: ReactNode, current = 'middle') {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const opened: string[] = [];
  act(() => root!.render(<Screen current={current} open={(id) => opened.push(id)}>{children}</Screen>));
  return { target: host.querySelector('#target')!, opened };
}

function touch(target: Element, type: string, x: number, y: number) {
  const finger = { clientX: x, clientY: y, identifier: 1 };
  const event = new Event(type, { bubbles: true, composed: true });
  Object.defineProperties(event, {
    touches: { value: type === 'touchstart' || type === 'touchmove' ? [finger] : [] },
    changedTouches: { value: [finger] },
  });
  target.dispatchEvent(event);
}

function swipe(target: Element, dx: number, dy = 0, x = 150) {
  touch(target, 'touchstart', x, 100);
  touch(target, 'touchend', x + dx, 100 + dy);
}

domTest('left opens next and right opens previous in drawn list order', () => {
  const { target, opened } = draw(<p id="target" />);
  swipe(target, -64, 12);
  swipe(target, 64, 12);
  expect(opened).toEqual(['last', 'first']);
});

domTest('short horizontal swipe stays on the thread', () => {
  const { target, opened } = draw(<p id="target" />);
  swipe(target, -63);
  expect(opened).toEqual([]);
});

domTest('mostly vertical swipe stays on the thread', () => {
  const { target, opened } = draw(<p id="target" />);
  swipe(target, -100, 75);
  expect(opened).toEqual([]);
});

domTest('a vertical scroll cannot turn into a swipe on release', () => {
  const { target, opened } = draw(<p id="target" />);
  touch(target, 'touchstart', 150, 100);
  touch(target, 'touchmove', 151, 120);
  touch(target, 'touchend', 55, 120);
  expect(opened).toEqual([]);
});

for (const [name, child] of [
  ['code block', <pre><code id="target" /></pre>],
  ['table', <table><tbody><tr><td id="target" /></tr></tbody></table>],
  ['diff', <div dangerouslySetInnerHTML={{ __html: '<diffs-container id="target"></diffs-container>' }} />],
  ['input', <input id="target" />],
  ['slider', <input id="target" type="range" />],
  ['textarea', <textarea id="target" />],
  ['select', <select id="target" />],
  ['editable text', <div contentEditable suppressContentEditableWarning><span id="target" /></div>],
  ['composer chrome', <div className="ib-pfoot"><span id="target" /></div>],
  ['dialog', <dialog open><span id="target" /></dialog>],
  ['menu', <div role="menu"><button id="target" /></div>],
] as const) {
  domTest(`swipe starting in ${name} stays on the thread`, () => {
    const { target, opened } = draw(child);
    swipe(target, -90);
    expect(opened).toEqual([]);
  });
}

domTest('swipe inside a horizontally scrolling element stays on the thread', () => {
  const { target, opened } = draw(<div style={{ overflowX: 'auto' }}><span id="target" /></div>);
  Object.defineProperty(target.parentElement, 'scrollWidth', { value: 300 });
  Object.defineProperty(target.parentElement, 'clientWidth', { value: 200 });
  swipe(target, -90);
  expect(opened).toEqual([]);
});

domTest('touch starting at the left edge stays on the thread', () => {
  const { target, opened } = draw(<p id="target" />);
  swipe(target, 100, 0, 23);
  expect(opened).toEqual([]);
});

domTest('first thread cannot swipe to a previous thread', () => {
  const { target, opened } = draw(<p id="target" />, 'first');
  swipe(target, 90);
  expect(opened).toEqual([]);
});

domTest('last thread cannot swipe to a next thread', () => {
  const { target, opened } = draw(<p id="target" />, 'last');
  swipe(target, -90);
  expect(opened).toEqual([]);
});

domTest('mouse pointer movement stays on the thread', () => {
  const { target, opened } = draw(<p id="target" />);
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', clientX: 150, buttons: 1 }));
  target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: 60, buttons: 1 }));
  target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse', clientX: 60 }));
  expect(opened).toEqual([]);
});
