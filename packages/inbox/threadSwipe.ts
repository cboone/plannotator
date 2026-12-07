import { useRef, type TouchEvent } from 'react';
import { lockSwipe, SWIPE_ROW_EDGE_PX } from './rowSwipe';
import { isEditableTarget } from './shortcuts/guards';

const THREAD_SWIPE_DISTANCE_PX = 64;

function readerAt(event: TouchEvent): HTMLElement | null {
  const path = event.nativeEvent.composedPath();
  const reader = path.find((node): node is HTMLElement =>
    node instanceof HTMLElement && node.matches('section.ib-pane[data-thread-id]'),
  );
  if (!reader || !event.currentTarget.contains(reader)) return null;
  for (const node of path) {
    if (node === reader) break;
    if (!(node instanceof Element)) continue;
    if (node.matches('input, textarea, select, [contenteditable]') && isEditableTarget(node)) return null;
    if (node.matches('.ib-pfoot, pre, table, diffs-container, input[type="range"], dialog, [role="menu"]')) return null;
    if (node.scrollWidth > node.clientWidth && /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowX)) return null;
  }
  return reader;
}

export function useThreadSwipe(thread: string | null, move: (direction: 1 | -1) => void) {
  const start = useRef<{ thread: string; id: number; x: number; y: number } | null>(null);
  const cancel = () => { start.current = null; };

  return {
    onTouchStart(event: TouchEvent) {
      cancel();
      if (!thread || event.touches.length !== 1) return;
      const finger = event.touches[0]!;
      if (finger.clientX < SWIPE_ROW_EDGE_PX || readerAt(event)?.dataset.threadId !== thread) return;
      start.current = { thread, id: finger.identifier, x: finger.clientX, y: finger.clientY };
    },
    onTouchMove(event: TouchEvent) {
      const from = start.current;
      const finger = event.touches[0];
      if (from && (event.touches.length !== 1 || !finger ||
        lockSwipe(finger.clientX - from.x, finger.clientY - from.y) === 'scroll')) cancel();
    },
    onTouchCancel: cancel,
    onTouchEnd(event: TouchEvent) {
      const from = start.current;
      cancel();
      if (!from || from.thread !== thread || event.touches.length !== 0) return;
      const finger = event.changedTouches[0];
      if (!finger || finger.identifier !== from.id) return;
      const dx = finger.clientX - from.x;
      const dy = finger.clientY - from.y;
      if (Math.abs(dx) < THREAD_SWIPE_DISTANCE_PX || lockSwipe(dx, dy) !== 'swipe') return;
      move(dx < 0 ? 1 : -1);
    },
  };
}
