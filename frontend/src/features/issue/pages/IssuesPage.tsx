import { ModulePlaceholderCard } from '@shared/components';

export function IssuesPage() {
  return (
    <ModulePlaceholderCard
      deliverableId="D-08 · Issue Module"
      wbsRef="WBS-7.2 Placeholder"
      title="Technical AI Issues"
      subtitle="Community Q&A discussions, proposed solutions, and accepted answers."
      plannedCapabilities={[
        'Open concrete AI engineering or research issues tagged with the shared taxonomy.',
        'Post replies, propose candidate solutions, and mark an accepted solution.',
        'Filter issues by open/closed status and tag.',
      ]}
    />
  );
}
