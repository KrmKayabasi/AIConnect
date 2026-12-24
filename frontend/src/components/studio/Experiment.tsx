import { useState, type ReactNode } from 'react';
import { Select } from '../ui/Select';

type Node = { tagName?: string; value?: string; children?: readonly Node[] };
const value = (node: Node): string => node.value ?? node.children?.map(value).join('') ?? '';
const numeric =
  /^([+−-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)\s*(%|ms|s|µs|ns|GB|MB|KB|fps|tokens\/s|tok\/s|x|×)?$/i;
function metricsOf(table: Node) {
  const rows = table.children
    ?.flatMap((section) => section.children ?? [])
    .filter((n) => n.tagName === 'tr')
    .map((row) =>
      (row.children ?? [])
        .filter((c) => c.tagName === 'th' || c.tagName === 'td')
        .map((c) => value(c).trim()),
    );
  if (!rows || rows.length < 3 || rows.length > 65) return [];
  const [labels, ...body] = rows;
  return labels.flatMap((name, index) => {
    if (!index || !name) return [];
    const matches = body.map((c) => numeric.exec(c[index] ?? ''));
    if (!matches.every((m) => m && m[2] === matches[0]?.[2])) return [];
    const series = matches.map((m, i) => ({
      name: body[i][0],
      label: body[i][index],
      value: Number(m![1].replace('−', '-')),
    }));
    if (series.some((row) => !Number.isFinite(row.value) || !row.name)) return [];
    const min = Math.min(0, ...series.map((r) => r.value)),
      max = Math.max(0, ...series.map((r) => r.value));
    const range = max - min || 1;
    return Number.isFinite(range) ? [{ index, name, series, min, range }] : [];
  });
}
export function Experiment({ node, children }: { node?: Node; children: ReactNode }) {
  const [metric, set] = useState<number>();
  const data = node ? metricsOf(node) : [];
  const active = data.find((d) => d.index === metric);
  if (!data.length) return children;
  return (
    <div className="experiment">
      <div className="metric-select">
        <button
          type="button"
          className="orbit-tool"
          aria-pressed={!!active}
          onClick={() => set(active ? undefined : data[0].index)}
        >
          {active ? 'Show table' : 'Visualize'}
        </button>
        {active && (
          <label>
            Metric{' '}
            <Select value={active.index} onChange={(e) => set(Number(e.target.value))}>
              {data.map((d) => (
                <option key={d.index} value={d.index}>
                  {d.name}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      {active ? (
        <div className="bench-bars" role="group" aria-label={active.name}>
          {active.series.map((item, i) => (
            <div className="bench-row" key={i}>
              <span>{item.name}</span>
              <span aria-hidden="true">
                <i
                  data-negative={item.value < 0}
                  style={{
                    left: (100 * (Math.min(0, item.value) - active.min)) / active.range + '%',
                    width: (100 * Math.abs(item.value)) / active.range + '%',
                  }}
                />
              </span>
              <b>{item.label}</b>
            </div>
          ))}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
