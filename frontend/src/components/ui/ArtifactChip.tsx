import type { ReactNode } from 'react';

export type ArtifactKind = 'model' | 'data' | 'paper' | 'repo';

export interface ArtifactChipProps {
  kind: ArtifactKind;
  /** Identifier shown in monospace, e.g. "bge-m3" or "arXiv 2402.03216". */
  label: string;
  /** External source. Renders an <a> that opens in a new tab when set. */
  href?: string;
  className?: string;
}

const KIND_LABELS: Record<ArtifactKind, string> = {
  model: 'Model',
  data: 'Data',
  paper: 'Paper',
  repo: 'Repo',
};

/**
 * Reference to a model, dataset, paper or repository used in a post.
 * The kind is color-coded; the identifier is monospace.
 */
export function ArtifactChip({ kind, label, href, className }: ArtifactChipProps) {
  const classes = ['aic-artifact-chip', `aic-artifact-${kind}`, className ?? '']
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <span className="aic-artifact-kind">{KIND_LABELS[kind]}</span>
      {/* Keeps the accessible name readable: "Paper: arXiv 2402.03216". */}
      <span className="visually-hidden">: </span>
      <span className="aic-artifact-name">{label}</span>
    </>
  );

  if (href) {
    return (
      <a
        className={classes}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${KIND_LABELS[kind]}: ${label} (opens in a new tab)`}
      >
        {content}
      </a>
    );
  }

  return <span className={classes}>{content}</span>;
}

export interface ArtifactListProps {
  children: ReactNode;
  className?: string;
  label?: string;
}

/** Wrapping row of ArtifactChips. */
export function ArtifactList({ children, className, label = 'Artifacts' }: ArtifactListProps) {
  return (
    <div className={`aic-artifact-list ${className ?? ''}`.trim()} role="group" aria-label={label}>
      {children}
    </div>
  );
}
