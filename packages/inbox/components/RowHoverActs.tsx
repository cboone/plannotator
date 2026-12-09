import { useContext, type ReactNode } from 'react';
import { IconCheckCircle, IconEnvelope } from '@pierre/icons';
import type { InboxListRow } from '@plannotator/core/inbox-types';
import { Icon } from '../icons';
import { tintProps } from '../parts/RowTint';
import { RowActsContext } from './rowActs';
import { ThreadActionButton } from './ThreadActionButton';
import { useShortcutAria } from '../shortcuts/hint';
import { inboxThreadShortcuts } from '../shortcuts/thread.shortcuts';

/** The row's own action. */
export type RowPrimary = 'read' | 'unread' | 'send' | 'unarchive';

const PRIMARY: Record<RowPrimary, { words: string; data: string; glyph: () => ReactNode }> = {
  read: { words: 'Mark read', data: 'mark-read', glyph: () => <IconCheckCircle size={15} className="ib-racts-pi" aria-hidden /> },
  unread: { words: 'Mark unread', data: 'mark-unread', glyph: () => <IconEnvelope size={15} className="ib-racts-pi" aria-hidden /> },
  send: { words: 'Send now', data: 'send-now', glyph: () => <Icon name="send" size={16} className="ib-racts-ic" /> },
  unarchive: { words: 'Unarchive', data: 'unarchive', glyph: () => <Icon name="inbox" size={16} className="ib-racts-ic" /> },
};

function primaryTip(primary: RowPrimary, recipient: string): ReactNode {
  if (primary === 'read') return `Mark read / quiet: out of the top until ${recipient} writes again`;
  if (primary === 'unread') return 'Mark unread: back to New, bold. Nothing is sent.';
  if (primary === 'send') return `Send now: put your reply into ${recipient}'s running turn without waiting for it to end`;
  return 'Unarchive: back to the Inbox';
}

export function RowHoverActs({ row: drawn, label, recipient, primary, tint, onPrimary }: { row: InboxListRow; label: string; recipient: string; primary: RowPrimary | null; tint?: string; onPrimary: () => void }) {
  const acts = useContext(RowActsContext);
  const archiveKeys = useShortcutAria({ scope: inboxThreadShortcuts, action: 'archive' });
  const snoozeKeys = useShortcutAria({ scope: inboxThreadShortcuts, action: 'snooze' });
  const priorityKeys = useShortcutAria({ scope: inboxThreadShortcuts, action: 'priority' });
  const menuRow = primary !== 'unarchive' ? acts?.forRow(drawn.thread_id) : null;
  const row = menuRow?.row ?? drawn;
  const offered = menuRow?.actions ?? [];
  const pin = offered.includes('pin') ? 'pin' : offered.includes('unpin') ? 'unpin' : null;
  const priority = offered.includes('priority-add') ? 'priority-add' : offered.includes('priority-remove') ? 'priority-remove' : null;
  const archive = offered.includes('archive');
  const snooze = offered.includes('snooze');
  const snoozeBlocked = snooze ? acts?.snoozeBlockedOf?.(row) : null;
  const copyId = offered.includes('copy-id');
  if (!primary && !copyId) return null;
  const p = primary ? PRIMARY[primary] : null;
  return (
    // A tag-coloured row's tint (its fills are the `data-tint` element's own): the ground matches the row's fill.
    <div className="ib-ract ib-racts" data-row-actions="" {...tintProps(tint)}>
      {acts && pin && <ThreadActionButton surface="row" action="star" label={`Star thread: ${label}`} tip={pin === 'unpin' ? 'Unstar thread' : 'Star thread'} pressed={pin === 'unpin'} icon="star" onClick={() => acts.onAction(row, pin)} />}
      {acts && priority && (
        <ThreadActionButton surface="row" action="priority" label={`Priority: ${label}`} tip={priority === 'priority-add' ? 'Add to Priority' : 'Remove from Priority'} pressed={priority === 'priority-remove'} keys={archive ? priorityKeys : undefined} icon={priority === 'priority-remove' ? 'toBottom' : 'toTop'} onClick={() => {
          acts.follow(row.thread_id, true);
          acts.onAction(row, priority);
        }} />
      )}
      {acts && copyId && <ThreadActionButton surface="row" action="copy-id" label={`Copy thread ID: ${label}`} tip="Copy thread ID" icon="hash" onClick={() => acts.onAction(row, 'copy-id')} />}
      {acts && archive && <ThreadActionButton surface="row" action="archive" tip="Archive" label={`Archive: ${label}`} keys={archiveKeys} icon="archive" onClick={() => acts.archive(row)} />}
      {acts && snooze && <ThreadActionButton surface="row" action="snooze" tip={snoozeBlocked ? `Snooze: update ${snoozeBlocked.name} first` : 'Snooze…'} label={`Snooze: ${label}`} keys={!snoozeBlocked && acts.snoozesOf?.(row) !== false ? snoozeKeys : undefined} icon="clock" onClick={(event) => {
        if (snoozeBlocked) acts.onSnoozeBlocked?.(row);
        else acts.snooze(row, event.currentTarget);
      }} />}
      {p && primary && (
        <ThreadActionButton surface="row" tip={primaryTip(primary, recipient)} label={`${p.words}: ${label}`} action={p.data} onClick={onPrimary}>
          {p.glyph()}
        </ThreadActionButton>
      )}
    </div>
  );
}
