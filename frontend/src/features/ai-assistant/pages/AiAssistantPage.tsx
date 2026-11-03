import { ModulePlaceholderCard } from '@shared/components';

export function AiAssistantPage() {
  return (
    <ModulePlaceholderCard
      deliverableId="D-12 · AI Assistant Module"
      wbsRef="WBS-10.4 Placeholder"
      title="AI Assistant & Suggestion Review"
      subtitle="Image/video inference and post drafting assistance — always reviewed by the user."
      plannedCapabilities={[
        'Request external model inference on uploaded images or videos.',
        'Generate post drafts or rewrite revisions from user prompts.',
        'Explicit Accept / Edit / Reject review dialog — AI never publishes autonomously.',
      ]}
    />
  );
}
