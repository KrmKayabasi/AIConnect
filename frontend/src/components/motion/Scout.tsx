import { useState } from 'react';
import { PilotBadge } from './Mascot';
import type { Scene } from '../studio/studio';
const hides: Record<Scene, [string, number, number, string]> = {
  summit: ['window', 84, 73, 'by the cabin'],
  balloons: ['basket', 75, 41, 'in a balloon'],
  coast: ['boat', 69, 63, 'by the lighthouse'],
  city: ['tram', 76, 70, 'on the evening train'],
  islands: ['boat', 70, 56, 'fishing'],
  wind: ['kite', 74, 37, 'on a kite'],
  fuji: ['window', 83, 53, 'in the pagoda'],
  bridge: ['tram', 71, 53, 'on the bridge'],
  polar: ['skates', 72, 75, 'skating'],
  orbit: ['satellite', 78, 26, 'in orbit'],
  falls: ['boat', 75, 67, 'by the waterfall'],
  desert: ['dune', 78, 57, 'behind a pyramid'],
  savanna: ['dune', 73, 64, 'on safari'],
};
export function HiddenPilot({ scene }: { scene: Scene }) {
  const [caught, setCaught] = useState(false);
  const [gone, hide] = useState(false);
  const [kind, x, y, label] = hides[scene];
  if (gone) return null;
  return (
    <button
      aria-label={'Find the pilot ' + label}
      type="button"
      className={'peek-pilot ' + kind + (caught ? ' caught' : '')}
      style={{ left: x + '%', top: y + '%' }}
      onClick={() => setCaught(true)}
      onAnimationEnd={(e) => {
        if (caught && e.target === e.currentTarget) hide(true);
      }}
    >
      <span>
        <PilotBadge />
        <i />
        <b />
      </span>
      {caught && <em>!</em>}
    </button>
  );
}
export function ScopePilot({ broken = false }: { broken?: boolean }) {
  return (
    <div className={'scope-pilot' + (broken ? ' broken' : '')} aria-hidden="true">
      <PilotBadge />
      <span>
        <i />
      </span>
      <b>{broken ? '⚙' : '?'}</b>
    </div>
  );
}
