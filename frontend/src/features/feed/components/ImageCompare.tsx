import { useState, type CSSProperties } from 'react';
import type { MediaResponse } from '@/types/feed';
import { Select } from '@/components/ui';

export function ImageCompare({ images, initial }: { images: MediaResponse[]; initial: number }) {
  const [left, setLeft] = useState(initial);
  const [right, setRight] = useState((initial + 1) % images.length);
  const [split, change] = useState(50);
  const [zoom, scale] = useState(1);
  const [focus, aim] = useState([50, 50]);
  const [broken, fail] = useState<string[]>([]);
  const center = () => aim([50, 50]);
  function picker(side: 'A' | 'B', value: number, other: number) {
    return (
      <label>
        {side}
        <Select
          aria-label={'Image ' + side}
          value={value}
          onChange={(event) => {
            const next = Number(event.target.value);
            const set = side === 'A' ? setLeft : setRight;
            if (next === other) (side === 'A' ? setRight : setLeft)(value);
            set(next);
          }}
        >
          {images.map((item, i) => (
            <option value={i} key={item.id}>
              Image {i + 1}
            </option>
          ))}
        </Select>
      </label>
    );
  }
  return (
    <div className="ab-view" data-backdrop>
      <div className="ab-controls">
        {picker('A', left, right)}
        <label>
          Zoom{' '}
          <input
            type="range"
            min={1}
            max={4}
            step={0.25}
            value={zoom}
            onChange={(e) => {
              scale(Number(e.target.value));
              if (e.target.value === '1') center();
            }}
          />
          <output>{zoom}×</output>
        </label>
        {picker('B', right, left)}
      </div>
      <div
        className="ab-window"
        style={
          {
            '--split': split + '%',
            '--zoom': zoom,
            '--origin': focus.join('% ') + '%',
          } as CSSProperties
        }
        onPointerDown={(e) => {
          if (zoom > 1 && e.target === e.currentTarget) {
            e.currentTarget.setPointerCapture(e.pointerId);
            const r = e.currentTarget.getBoundingClientRect();
            aim([((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100]);
          }
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId) || zoom === 1) return;
          const r = e.currentTarget.getBoundingClientRect();
          const clamp = (n: number) => Math.max(0, Math.min(100, n));
          aim([
            clamp(((e.clientX - r.left) / r.width) * 100),
            clamp(((e.clientY - r.top) / r.height) * 100),
          ]);
        }}
      >
        {[right, left].map((i, j) => (
          <div className={j ? 'ab-a' : 'ab-b'} key={j}>
            {broken.includes(images[i].id) ? (
              <span>Image unavailable</span>
            ) : (
              <img
                draggable={false}
                src={images[i].url}
                alt={'Image ' + (i + 1)}
                onError={() => fail((b) => [...b, images[i].id])}
              />
            )}
          </div>
        ))}
        <span className="ab-handle" aria-hidden="true">
          ‹ ›
        </span>
        <input
          type="range"
          min="0"
          max="100"
          value={split}
          aria-label="Comparison divider"
          aria-valuetext={split + '% image A'}
          onChange={(e) => change(Number(e.target.value))}
        />
      </div>
      <p>
        Slide to compare ·{' '}
        {zoom > 1 ? 'Touch either image to move both views' : 'Zoom in to inspect details'}
      </p>
    </div>
  );
}
