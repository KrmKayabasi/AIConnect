import { useState } from 'react';
import type { InterestTag } from '@/types/account';
const pageSize = 21;
function point(index: number, size: number, selected: boolean) {
  const outer = index >= 7;
  const angle =
    ((outer ? index - 7 : index) * Math.PI * 2) / (outer ? size - 7 : Math.min(7, size)) -
    (outer ? 1.27 : 1.57);
  const radius = (outer ? 42 : 23) - (selected ? 3 : 0);
  return { x: 50 + Math.cos(angle) * radius, y: 50 + Math.sin(angle) * radius };
}
export function Constellation({
  tags,
  picked,
  toggle,
  disabled,
}: {
  tags: InterestTag[];
  picked: Set<string>;
  toggle: (id: string) => void;
  disabled: (tag: string) => boolean;
}) {
  const [hover, setHover] = useState('');
  const [page, setPage] = useState(0);
  const stars = tags.slice(page * pageSize, (page + 1) * pageSize);
  const points = stars.map((t, i) => point(i, stars.length, picked.has(t.id)));
  const current = stars.find((t) => t.id === hover);
  return (
    <div className="star-atlas">
      <div className="cosmos">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {Array.from({ length: 104 }, (_, i) => (
            <circle
              key={i}
              cx={(i * 89) % 101}
              cy={(19 * i * i + 47 * i) % 101}
              r={i % 7 ? 0.17 : 0.34}
              fill="white"
              opacity={((i % 5) + 1) / 8}
            />
          ))}
          <circle cx="50" cy="50" r="23" stroke="#939ef855" fill="none" strokeWidth=".26" />
          <circle
            cx="50"
            cy="50"
            r="42"
            stroke="#939ef855"
            fill="none"
            strokeDasharray="1 2"
            strokeWidth=".36"
          />
          {stars.map(
            (tag, i) =>
              picked.has(tag.id) && (
                <line
                  key={tag.id}
                  x1={50}
                  y1={50}
                  x2={points[i].x}
                  y2={points[i].y}
                  stroke="#87edff"
                  strokeWidth=".57"
                />
              ),
          )}
        </svg>
        <span className="star-core" aria-hidden="true" />
        {stars.map((t, i) => (
          <button
            key={t.id}
            className={'star-node hue-' + (i % 5)}
            style={{ left: points[i].x + '%', top: points[i].y + '%' }}
            type="button"
            aria-label={'Star for ' + t.name}
            aria-pressed={picked.has(t.id)}
            disabled={disabled(t.id)}
            onPointerEnter={() => setHover(t.id)}
            onFocus={() => setHover(t.id)}
            onClick={() => {
              setHover(t.id);
              toggle(t.id);
            }}
          >
            <span>{picked.has(t.id) ? '✓' : t.name.slice(0, 2).toUpperCase()}</span>
          </button>
        ))}
      </div>
      <div className="star-key">
        <small>TOPIC MAP</small>
        <strong>{current ? current.name : 'Your galaxy'}</strong>
        <p>
          {current
            ? picked.has(current.id)
              ? 'In your orbit · Select again to remove.'
              : 'Select this star to add it.'
            : 'Pick a star to explore articles and issues below.'}
        </p>
        <div className="star-chips">
          {stars.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-label={t.name}
              onFocus={() => setHover(t.id)}
              onPointerEnter={() => setHover(t.id)}
              aria-pressed={picked.has(t.id)}
              disabled={disabled(t.id)}
              onClick={() => {
                setHover(t.id);
                toggle(t.id);
              }}
            >
              {picked.has(t.id) ? '✓ ' : ''}
              {t.name}
            </button>
          ))}
        </div>
        {tags.length > pageSize && (
          <button
            type="button"
            onClick={() => setPage((page + 1) % Math.ceil(tags.length / pageSize))}
          >
            Next constellation →
          </button>
        )}
      </div>
    </div>
  );
}
