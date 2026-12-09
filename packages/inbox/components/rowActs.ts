import { createContext } from 'react';
import type { InboxListRow } from '@plannotator/core/inbox-types';
import type { RowMenuAction } from '../rowMenu';

export interface RowActs {
  forRow: (id: string) => { row: InboxListRow; actions: RowMenuAction[] } | null;
  onAction: (row: InboxListRow, action: RowMenuAction) => unknown;
  follow: (id: string, force?: boolean) => void;
  snoozeBlockedOf?: (row: InboxListRow) => { name: string } | null;
  onSnoozeBlocked?: (row: InboxListRow) => void;
  snoozesOf?: (row: InboxListRow) => boolean;
  /** The menu's Archive on this row. */
  archive: (row: InboxListRow) => void;
  /** The row's menu, opened at its Snooze times under `from` (H's menu): nothing is snoozed until a time is picked. */
  snooze: (row: InboxListRow, from: HTMLElement) => void;
}

export const RowActsContext = createContext<RowActs | null>(null);
