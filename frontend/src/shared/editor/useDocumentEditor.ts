import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { sameSortedTagIds } from '@/components/ui';
import type { TagResponse } from '@/types/article';
import { ApiError } from '@shared/api/client';
import { useLeaveGuard } from '@shared/hooks/useLeaveGuard';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { focusFirstInvalidField } from '@shared/utils/navigation';
import { codePointLength } from '@shared/utils/validators';

/** Text only, text beside its preview (wide screens), or preview only. */
export type EditorView = 'write' | 'split' | 'preview';

type BaseField = 'title' | 'body_md' | 'tag_ids';

interface Limits {
  min: number;
  max: number;
}

export interface UseDocumentEditorOptions<Extra extends string> {
  mode: 'create' | 'edit';
  initial?: { title: string; body_md: string; tags: TagResponse[] };
  limits: { title: Limits; body: Limits; tags: Limits };
  /** Names the body in its messages, e.g. "Article body". */
  bodyLabel: string;
  /** A field only this kind of document has; it sits between the body and the tags. */
  extra?: { name: Extra; error: string | null; isDirty: boolean };
  /** Where Cancel leads. */
  backHref: string;
  /** Submitting does nothing while true (tags still loading, issue closed…). */
  submitBlocked: boolean;
  /** Saves, updates the caches and resolves with the path of the saved document. */
  save: (base: { title: string; body_md: string; tag_ids: string[] }) => Promise<string>;
  /** Called when the writer leaves without saving. */
  onDiscard?: () => void;
  /** Message for a failed save that isn't about one field. */
  describeError: (caught: unknown) => string;
}

function textError(value: string, label: string, { min, max }: Limits): string | null {
  const length = codePointLength(value.trim());
  if (length < min) {
    return `${label} is required.`;
  }
  return length > max ? `${label} must be at most ${max} characters.` : null;
}

function tagsError(count: number, { min, max }: Limits): string | null {
  if (count < min) {
    return `Add at least ${min} ${min === 1 ? 'tag' : 'tags'}.`;
  }
  return count > max ? `Choose at most ${max} tags.` : null;
}

/**
 * Form state shared by the article and issue editors: title, Markdown body and tags, with
 * validation, server field errors, focus on the first invalid field and the unsaved-changes guard.
 */
export function useDocumentEditor<Extra extends string = never>({
  mode,
  initial,
  limits,
  bodyLabel,
  extra,
  backHref,
  submitBlocked,
  save,
  onDiscard,
  describeError,
}: UseDocumentEditorOptions<Extra>) {
  type Field = BaseField | Extra;
  type FieldErrors = Partial<Record<Field, string | null>>;

  const navigate = useNavigate();
  const isDesktop = useMediaQuery('(min-width: 1200px)');

  const initialTitle = initial?.title ?? '';
  const initialBody = initial?.body_md ?? '';
  const initialTags = initial?.tags ?? [];

  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [tags, setTags] = useState<TagResponse[]>(initialTags);
  const [chosenView, setView] = useState<EditorView>('split');
  const view = !isDesktop && chosenView === 'split' ? 'write' : chosenView;

  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiErrors, setApiErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDiscard, setShowDiscard] = useState(false);

  const submittingRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const pendingFocusRef = useRef<Field[]>([]);
  const [focusSeq, setFocusSeq] = useState(0);

  useEffect(() => {
    void focusSeq;
    if (isSubmitting || pendingFocusRef.current.length === 0) {
      return;
    }
    const fields = pendingFocusRef.current;
    if (view === 'preview') {
      // The fields are hidden there; come back once they are on screen.
      setView('split');
      return;
    }
    pendingFocusRef.current = [];
    focusFirstInvalidField(formRef.current, fields);
  }, [isSubmitting, focusSeq, view]);

  // Page order, which is also the order the first invalid field is looked up in.
  const clientErrors: [Field, string | null][] = [
    ['title', textError(title, 'Title', limits.title)],
    ['body_md', textError(body, bodyLabel, limits.body)],
    ...(extra ? [[extra.name, extra.error] as [Field, string | null]] : []),
    ['tag_ids', tagsError(tags.length, limits.tags)],
  ];

  const errorOf = (field: Field): string | null =>
    apiErrors[field] ??
    (hasAttemptedSubmit || touched[field]
      ? (clientErrors.find(([name]) => name === field)?.[1] ?? null)
      : null);

  const isDirty =
    Boolean(extra?.isDirty) ||
    (mode === 'create'
      ? title.trim().length > 0 || body.trim().length > 0 || tags.length > 0
      : title !== initialTitle || body !== initialBody || !sameSortedTagIds(tags, initialTags));

  const guard = useLeaveGuard(isDirty && !isSubmitting);

  const touch = (field: Field) => setTouched((prev) => ({ ...prev, [field]: true }));
  const clearApiError = (field: Field) => {
    if (apiErrors[field]) {
      setApiErrors((prev) => ({ ...prev, [field]: null }));
    }
  };
  const changeTags = (update: (current: TagResponse[]) => TagResponse[]) => {
    setTags(update);
    touch('tag_ids');
    clearApiError('tag_ids');
  };

  const focusFields = (fields: Field[]) => {
    pendingFocusRef.current = fields;
    setFocusSeq((n) => n + 1);
  };

  const cancel = () => {
    if (isDirty) {
      setShowDiscard(true);
      return;
    }
    navigate(backHref);
  };

  const confirmDiscard = () => {
    setShowDiscard(false);
    onDiscard?.();
    if (guard.isBlocked) {
      guard.proceed();
      return;
    }
    guard.allowNextNavigation();
    navigate(backHref);
  };

  const keepEditing = () => {
    setShowDiscard(false);
    if (guard.isBlocked) {
      guard.stay();
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || submitBlocked) {
      return;
    }

    setHasAttemptedSubmit(true);
    setSubmitError(null);
    setApiErrors({});

    const invalid = clientErrors.filter(([, error]) => error).map(([field]) => field);
    if (invalid.length > 0) {
      focusFields(invalid);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const path = await save({ title, body_md: body, tag_ids: tags.map((tag) => tag.id) });
      guard.allowNextNavigation();
      navigate(path, { replace: mode === 'edit' });
    } catch (caught) {
      if (!(caught instanceof ApiError) || caught.status !== 422) {
        setSubmitError(describeError(caught));
        return;
      }
      const mapped: FieldErrors = {};
      for (const [rawField, message] of Object.entries(caught.fieldErrors)) {
        const known = clientErrors.find(([field]) => field === rawField.split('.')[0]);
        if (known) {
          mapped[known[0]] ??= message;
        }
      }
      setApiErrors(mapped);
      const rejected = clientErrors.map(([field]) => field).filter((field) => mapped[field]);
      if (rejected.length > 0) {
        focusFields(rejected);
      } else {
        setSubmitError(caught.detail || 'Check your inputs and try again.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return {
    formRef,
    handleSubmit: (event: FormEvent<HTMLFormElement>) => void submit(event),
    isSubmitting,
    submitError,
    dismissSubmitError: () => setSubmitError(null),
    body,
    view,
    setView,
    isDesktop,
    cancel,
    errorOf,
    touch,
    clearApiError,
    titleProps: {
      name: 'title',
      value: title,
      maxLength: limits.title.max,
      onChange: (event: { target: { value: string } }) => {
        setTitle(event.target.value);
        clearApiError('title');
      },
      onBlur: () => touch('title'),
      error: errorOf('title'),
      required: true,
    },
    bodyProps: {
      name: 'body_md',
      value: body,
      maxLength: limits.body.max,
      onChange: (next: string) => {
        setBody(next);
        clearApiError('body_md');
      },
      onBlur: () => touch('body_md'),
      error: errorOf('body_md'),
      required: true,
    },
    tagProps: {
      name: 'tag_ids',
      label: 'Tags',
      selectedTags: tags,
      minTags: limits.tags.min,
      maxTags: limits.tags.max,
      required: true,
      error: errorOf('tag_ids'),
      onAddTag: (tag: TagResponse) => changeTags((prev) => [...prev, tag]),
      onRemoveTag: (tagId: string) => changeTags((prev) => prev.filter((tag) => tag.id !== tagId)),
      onSelectChange: () => clearApiError('tag_ids'),
    },
    discardProps: {
      isOpen: guard.isBlocked || showDiscard,
      onConfirm: confirmDiscard,
      onCancel: keepEditing,
    },
  };
}
