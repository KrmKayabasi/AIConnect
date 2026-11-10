import { ModulePlaceholderCard } from '@shared/components';

export function CommunitiesPage() {
  return (
    <ModulePlaceholderCard
      deliverableId="D-09 · Community Module"
      wbsRef="WBS-8.2 Placeholder"
      title="Communities"
      subtitle="Focused spaces around AI subfields, labs, and study circles."
      plannedCapabilities={[
        'Request new communities, browse the community directory, and join or leave communities.',
        'Role-aware community membership management (community admin and member permissions).',
        'Share posts within communities and read dedicated community feeds.',
      ]}
    />
  );
}
