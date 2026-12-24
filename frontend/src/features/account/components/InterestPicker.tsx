import { Constellation } from './Constellation';
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckIcon, ErrorAlert, PendingLabel } from '@/components/ui';
import type { InterestTag, PublicProfileResponse } from '@/types/account';
import { MAX_INTEREST_TAGS } from '@shared/utils/validators';
import { updateMe } from '../api/accountApi';
import { parseAccountApiError } from '../api/accountErrors';
import { profileQueryKey } from '../hooks/useProfile';
import { useTags } from '../hooks/useTags';

export interface InterestPickerProps {
  galaxy?: boolean;
  onExplore?: (tag?: InterestTag) => void;
  username: string;
  interests: InterestTag[];
  onSaved: () => void;
  /** Left out for a member without interests: there is nothing to go back to. */
  onCancel?: () => void;
}

/** Picks interest tags in place and saves them to the profile (FR-06). */
export function InterestPicker({
  username,
  interests,
  onSaved,
  onCancel,
  galaxy,
  onExplore,
}: InterestPickerProps) {
  const queryClient = useQueryClient();
  const tagsQuery = useTags();
  const titleId = useId();
  const [picked, setPicked] = useState(() => new Set(interests.map((tag) => tag.id)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [space, show] = useState(Boolean(galaxy));
  const atLimit = picked.size >= MAX_INTEREST_TAGS;
  const unchanged =
    picked.size === interests.length && interests.every((tag) => picked.has(tag.id));

  const toggle = (tagId: string) => {
    if (space)
      onExplore?.(picked.has(tagId) ? undefined : tagsQuery.data?.find((t) => t.id === tagId));
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(tagId)) {
        next.add(tagId);
      }
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await updateMe({ interest_tag_ids: [...picked] });
      queryClient.setQueryData<PublicProfileResponse | undefined>(
        profileQueryKey(username),
        (cached) => (cached ? { ...cached, interest_tags: saved.interest_tags } : cached),
      );
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      onSaved();
    } catch (caught) {
      const parsed = parseAccountApiError(caught);
      setError(parsed.fieldErrors.interest_tag_ids ?? parsed.detail);
      setSaving(false);
    }
  };

  return (
    <section className="aic-interest-picker" aria-labelledby={titleId}>
      <div>
        <h2 id={titleId} className="aic-interest-picker-title">
          What are you working on?
        </h2>
        <p className="aic-interest-picker-text">
          Pick a few topics. Explore and your suggestions will follow them.
        </p>
      </div>

      <button
        type="button"
        className="orbit-tool align-self-start"
        aria-pressed={space}
        onClick={() => {
          show(!space);
          onExplore?.();
        }}
      >
        {space ? 'List view' : '✧ Galaxy view'}
      </button>
      {error ? <ErrorAlert className="mb-0" message={error} /> : null}

      {tagsQuery.isError && !tagsQuery.data ? (
        <ErrorAlert
          className="mb-0"
          message="Topics did not load."
          onRetry={() => void tagsQuery.refetch()}
          isRetrying={tagsQuery.isRefetching}
        />
      ) : space && tagsQuery.data ? (
        <Constellation
          tags={tagsQuery.data}
          picked={picked}
          disabled={(id) => saving || (!picked.has(id) && atLimit)}
          toggle={toggle}
        />
      ) : (
        <div
          className="aic-interest-picker-topics"
          role="group"
          aria-labelledby={titleId}
          aria-busy={tagsQuery.isPending || undefined}
        >
          {(tagsQuery.data ?? []).map((tag) => {
            const on = picked.has(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                className="aic-chip"
                aria-pressed={on}
                disabled={saving || (!on && atLimit)}
                onClick={() => toggle(tag.id)}
              >
                {on ? <CheckIcon size={14} aria-hidden="true" /> : null}
                {tag.name}
              </button>
            );
          })}
        </div>
      )}

      <div className="aic-interest-picker-foot">
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving || unchanged}
          aria-busy={saving || undefined}
          onClick={() => void save()}
        >
          <PendingLabel pending={saving} pendingLabel="Saving…">
            Save interests
          </PendingLabel>
        </button>
        {onCancel ? (
          <button
            type="button"
            className="btn aic-btn-surface"
            disabled={saving}
            onClick={onCancel}
          >
            Cancel
          </button>
        ) : null}
        <span aria-live="polite">
          {atLimit ? `${picked.size} picked, the most you can have` : `${picked.size} picked`}
        </span>
      </div>
    </section>
  );
}
