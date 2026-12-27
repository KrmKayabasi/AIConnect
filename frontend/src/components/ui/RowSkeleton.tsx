export interface RowSkeletonProps {
  rows?: number;
  /** Rows that start with a person show a circle instead of a tile. */
  round?: boolean;
  /** Leave out the middle line, for rows without an excerpt. */
  short?: boolean;
}

/** Placeholder rows for a list of `.aic-row` items; the caller labels the busy region. */
export function RowSkeleton({ rows = 3, round = false, short = false }: RowSkeletonProps) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="aic-row">
          <span
            className={`aic-skeleton aic-row-skeleton-tile ${round ? 'is-round' : ''}`.trim()}
          />
          <div className="aic-row-text">
            <span className="aic-skeleton" style={{ width: '64%', height: '1.25rem' }} />
            {short ? null : <span className="aic-skeleton" style={{ width: '92%' }} />}
            <span className="aic-skeleton" style={{ width: '38%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}
