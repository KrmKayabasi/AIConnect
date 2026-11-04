import { lazy, Suspense } from 'react';
import { LoadingSpinner } from '@/components/ui';

const LazyStyleGuidePage = import.meta.env.DEV
  ? lazy(() =>
      import('@/pages/StyleGuidePage').then((module) => ({ default: module.StyleGuidePage })),
    )
  : null;

export function DevStyleGuideRoute() {
  if (!LazyStyleGuidePage) {
    return null;
  }

  return (
    <Suspense fallback={<LoadingSpinner label="Loading style guide..." />}>
      <LazyStyleGuidePage />
    </Suspense>
  );
}
