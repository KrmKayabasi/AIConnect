import { ModulePlaceholderCard } from '@shared/components';

export function NotificationsPage() {
  return (
    <ModulePlaceholderCard
      deliverableId="D-13 · Notification Module (Optional)"
      wbsRef="WBS-11.2 Placeholder"
      title="Notifications"
      subtitle="Real-time updates for followed members, groups, and community activity."
      plannedCapabilities={[
        'Stored notifications produced from follow, like, comment, and group Kafka events.',
        'Live WebSocket delivery and unread badge counters.',
        'Mark-as-read controls and direct links to referenced content.',
      ]}
    />
  );
}
