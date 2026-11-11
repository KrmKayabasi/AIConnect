import { ModulePlaceholderCard } from '@shared/components';

export function SearchPage() {
  return (
    <ModulePlaceholderCard
      deliverableId="D-10 · Search Module"
      wbsRef="WBS-9.2 Placeholder"
      title="Community Search"
      subtitle="Unified keyword search across posts, articles, issues, communities, and members."
      plannedCapabilities={[
        'Elasticsearch-backed keyword query with content-type and tag filters.',
        'Highlighted snippets and paginated results across all community entities.',
        'Near-real-time indexing via Kafka content events.',
      ]}
    />
  );
}
