import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useEffect, useRef } from 'react';
import type { SearchHit } from '@/types/search';
import { getArticle } from '@features/article';
import { getIssue } from '@features/issue';
import { getPost } from '@features/feed';
import { getProfileByUsername } from '@features/account';
import { apiFetch } from '@shared/api/client';
import { isAllowedImageUrl } from '@/components/ui';
import { searchHitPath, SEARCH_TYPE_LABELS } from '../utils/searchState';

type Snippet = { text: string; image?: string | null; label?: string };
async function peek(h: SearchHit, signal: AbortSignal): Promise<Snippet> {
  switch (h.type) {
    case 'post': {
      const p = await getPost(h.id, signal);
      return { text: p.body || 'Media post', image: p.media.find((m) => m.kind === 'image')?.url };
    }
    case 'article': {
      const a = await getArticle(h.id, signal);
      return {
        text:
          a.body_md
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .trim()
            .split(/\n\s*\n/)
            .find((x) => !x.startsWith('#')) || a.title,
        image: a.media?.[0]?.url,
      };
    }
    case 'issue': {
      const issue = await getIssue(h.id, signal);
      return {
        label: issue.accepted_solution ? 'Accepted solution' : 'Description',
        text: issue.accepted_solution?.body_md ?? issue.body_md,
      };
    }
    case 'user': {
      if (!h.username) return { text: h.title_or_excerpt };
      const user = await getProfileByUsername(h.username, signal);
      return {
        text: user.bio || '@' + user.username,
        label: user.interest_tags.map((t) => '#' + t.name).join(' · '),
        image: user.avatar_url,
      };
    }
    case 'community': {
      const c = await apiFetch<{
        description: string | null;
        member_count: number;
        cover_image_url: string | null;
      }>(searchHitPath(h), { signal });
      return {
        text: c.description || h.title_or_excerpt,
        label: c.member_count + ' members',
        image: c.cover_image_url,
      };
    }
  }
}
export function QuickLook({
  hit,
  pinned,
  close,
}: {
  hit: SearchHit;
  pinned: boolean;
  close: () => void;
}) {
  const preview = useQuery({
    queryKey: ['hit-preview', hit.type, hit.id],
    queryFn: ({ signal }) => peek(hit, signal),
    staleTime: 30000,
    retry: false,
  });
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = panel.current?.closest('article');
    function outside(event: MouseEvent) {
      if (pinned && event.target instanceof Node && !row?.contains(event.target)) close();
    }
    document.addEventListener('click', outside);
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') close();
    }
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      document.removeEventListener('click', outside);
    };
  }, [close, pinned]);
  const url = isAllowedImageUrl(preview.data?.image);
  const content = (
    <div className="peek-content" data-kind={hit.type}>
      <small>{SEARCH_TYPE_LABELS[hit.type]} · Preview</small>
      {url && <img src={url} alt="" />}
      {hit.type !== 'post' && <h3>{hit.title_or_excerpt}</h3>}
      {preview.data?.label && <strong>{preview.data.label}</strong>}
      <p>{preview.isPending ? 'Opening preview…' : preview.data?.text || 'Preview unavailable'}</p>
      {pinned && (
        <Link className="btn btn-primary" to={searchHitPath(hit)}>
          Open {hit.type} →
        </Link>
      )}
    </div>
  );
  return (
    <aside
      ref={panel}
      className="peek-aside"
      data-pinned={pinned}
      aria-label="Result preview"
      aria-hidden={!pinned}
    >
      {content}
    </aside>
  );
}
