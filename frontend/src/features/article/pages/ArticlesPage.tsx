import { ModulePlaceholderCard } from '@shared/components';

export function ArticlesPage() {
  return (
    <ModulePlaceholderCard
      deliverableId="D-07 · Article Module"
      wbsRef="WBS-6.2 Placeholder"
      title="Technical Articles"
      subtitle="Long-form Markdown articles organized by AI topics and tags."
      plannedCapabilities={[
        'Markdown editor with live preview and server-side sanitization.',
        'Browse and filter community articles by topic and tag taxonomy.',
        'Author ownership controls for publishing, editing, and deleting articles.',
      ]}
    />
  );
}
