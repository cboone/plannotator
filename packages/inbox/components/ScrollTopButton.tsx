import { Icon } from '../icons';

export function ScrollTopButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ib-iconbtn ib-scroll-top" aria-label="Scroll to top" onClick={onClick}>
      <Icon name="arrowUp" size={18} />
    </button>
  );
}
