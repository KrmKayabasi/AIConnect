import type { ReactNode } from 'react';

export interface ModulePlaceholderCardProps {
  deliverableId: string;
  wbsRef: string;
  title: string;
  subtitle: string;
  plannedCapabilities: string[];
  children?: ReactNode;
}

export function ModulePlaceholderCard({
  deliverableId,
  wbsRef,
  title,
  subtitle,
  plannedCapabilities,
  children,
}: ModulePlaceholderCardProps) {
  return (
    <section className="aic-reading-width mx-auto">
      <div className="mb-3">
        <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
          <span className="badge text-bg-dark">{deliverableId}</span>
          <span className="badge bg-secondary-subtle text-secondary-emphasis">{wbsRef}</span>
        </div>
        <h1 className="h3 mb-1">{title}</h1>
        <p className="text-secondary mb-0">{subtitle}</p>
      </div>

      <div className="card shadow-sm border-0 mb-4">
        <div className="card-body p-4">
          <h2 className="h6 text-uppercase text-secondary fw-semibold mb-3">
            Planned Module Scope
          </h2>
          <ul className="mb-0 ps-3">
            {plannedCapabilities.map((item) => (
              <li key={item} className="mb-2 text-body-secondary">
                {item}
              </li>
            ))}
          </ul>
          {children ? <div className="mt-4 pt-3 border-top">{children}</div> : null}
        </div>
      </div>
    </section>
  );
}
