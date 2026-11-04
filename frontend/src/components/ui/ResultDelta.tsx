import { formatRelativeChange } from './format';

export type ResultTrend = 'better' | 'worse' | 'neutral';

export interface ResultMetric {
  /** Metric name, e.g. "Recall@5" or "p95 latency". */
  label: string;
  before: number | string;
  after: number | string;
  /** Display delta. Computed from numeric before/after when omitted. */
  delta?: string;
  /**
   * Whether the change is an improvement. Direction depends on the metric
   * (higher recall is better, higher latency is worse), so it is explicit.
   */
  trend?: ResultTrend;
}

export interface ResultDeltaProps {
  metrics: ResultMetric[];
  /** Evaluation context, e.g. "eval · MS MARCO dev · n=6,980". */
  source?: string;
  title?: string;
  compact?: boolean;
  className?: string;
}

function resolveDelta(metric: ResultMetric): string | null {
  if (metric.delta) {
    return metric.delta;
  }
  if (typeof metric.before === 'number' && typeof metric.after === 'number') {
    return formatRelativeChange(metric.before, metric.after);
  }
  return null;
}

/**
 * Before → after result panel attached to posts that report an experiment.
 * Better changes use the success tint, regressions the warning tint.
 */
export function ResultDelta({
  metrics,
  source,
  title = 'Result',
  compact = false,
  className,
}: ResultDeltaProps) {
  const classes = ['aic-result', compact ? 'aic-result-compact' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <figure className={classes}>
      {!compact || source ? (
        <figcaption className="aic-result-head">
          <span className="aic-result-title">{title}</span>
          {source ? <span className="aic-result-source">{source}</span> : null}
        </figcaption>
      ) : null}

      <dl className="aic-result-list">
        {metrics.map((metric) => {
          const delta = resolveDelta(metric);
          const trend = metric.trend ?? 'neutral';
          return (
            <div key={metric.label} className="aic-result-row">
              <dt className="aic-result-label">{metric.label}</dt>
              <dd className="aic-result-values">
                <span className="visually-hidden">from</span>
                <span className="aic-result-before">{metric.before}</span>
                <span className="aic-result-arrow" aria-hidden="true">
                  →
                </span>
                <span className="visually-hidden">to</span>
                <span className="aic-result-after">{metric.after}</span>
                {delta ? (
                  <span className={`aic-result-delta aic-result-delta-${trend}`}>
                    {delta}
                    {trend !== 'neutral' ? (
                      <span className="visually-hidden">
                        {trend === 'better' ? ' (improvement)' : ' (regression)'}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </dd>
            </div>
          );
        })}
      </dl>
    </figure>
  );
}
