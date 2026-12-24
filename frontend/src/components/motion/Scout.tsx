import { PilotBadge } from './Mascot';
export function ScopePilot({ broken = false }: { broken?: boolean }) {
  return (
    <div className={'scope-pilot' + (broken ? ' broken' : '')} aria-hidden="true">
      <PilotBadge anger={broken ? 1 : 0} />
      <span className="scope-tube">
        <i />
      </span>
      <b>{broken ? '⚙' : '?'}</b>
    </div>
  );
}
