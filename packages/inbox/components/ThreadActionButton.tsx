import type { MouseEvent, ReactNode } from 'react';
import { Icon } from '../icons';
import { RowTip } from './RowTip';
import { Tip } from './Tip';

export function ThreadActionButton({ surface, action, label, tip = label, keys, pressed, icon, onClick, children }: {
  surface: 'row' | 'thread';
  action: string;
  label: string;
  tip?: ReactNode;
  keys?: string;
  pressed?: boolean;
  icon?: Parameters<typeof Icon>[0]['name'];
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  children?: ReactNode;
}) {
  const button = (
    <button
      type="button"
      className={surface === 'row' ? 'ib-racti' : 'ib-iconbtn ib-thread-act'}
      aria-label={label}
      aria-keyshortcuts={keys}
      aria-pressed={pressed}
      {...{ [`data-${surface}-${action}`]: '' }}
      onClick={(event) => {
        if (surface === 'row') event.stopPropagation();
        onClick(event);
      }}
    >
      {icon ? <Icon name={icon} size={16} className={surface === 'row' ? 'ib-racts-ic' : undefined} /> : children}
    </button>
  );
  return surface === 'row' ? <RowTip armed content={tip}>{button}</RowTip> : <Tip content={tip}>{button}</Tip>;
}
