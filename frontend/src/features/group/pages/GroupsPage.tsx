import { ModulePlaceholderCard } from '@shared/components';

export function GroupsPage() {
  return (
    <ModulePlaceholderCard
      deliverableId="D-09 · Group Module"
      wbsRef="WBS-8.2 Placeholder"
      title="Community Groups"
      subtitle="Focused spaces around AI subfields, labs, and study circles."
      plannedCapabilities={[
        'Create groups, browse the group directory, and join or leave communities.',
        'Role-aware group membership management (owner and member permissions).',
        'Share posts within groups and read dedicated group feeds.',
      ]}
    />
  );
}
