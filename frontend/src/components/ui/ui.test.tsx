import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ActionBar } from './ActionBar';
import { ArtifactChip } from './ArtifactChip';
import { Avatar } from './Avatar';
import { formatCompactCount, formatRelativeChange } from './format';
import { PostCard } from './PostCard';
import { ResultDelta } from './ResultDelta';

describe('formatCompactCount', () => {
  it.each([
    [0, '0'],
    [980, '980'],
    [4210, '4.2k'],
    [12000, '12k'],
    [999_950, '1M'],
    [1_250_000, '1.3M'],
  ])('formats %d as %s', (value, expected) => {
    expect(formatCompactCount(value)).toBe(expected);
  });
});

describe('formatRelativeChange', () => {
  it('returns a signed percentage', () => {
    expect(formatRelativeChange(0.61, 0.78)).toBe('+27.9%');
    expect(formatRelativeChange(152, 140)).toBe('−7.9%');
  });

  it('returns null for a zero baseline', () => {
    expect(formatRelativeChange(0, 5)).toBeNull();
  });
});

describe('ActionBar', () => {
  it('shows compact counts and exposes toggle state', () => {
    const onLike = vi.fn();
    render(<ActionBar replies={24} reposts={8} likes={112} views={4210} liked onLike={onLike} />);

    const like = screen.getByRole('button', { name: 'Like, 112 likes' });
    expect(like).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('img', { name: '4210 views' })).toHaveTextContent('4.2k');

    fireEvent.click(like);
    expect(onLike).toHaveBeenCalledTimes(1);
  });

  it('labels the save toggle by its state', () => {
    const { rerender } = render(<ActionBar />);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-pressed', 'false');

    rerender(<ActionBar bookmarked />);
    expect(screen.getByRole('button', { name: 'Remove from saved' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('PostCard', () => {
  it('renders the X-style meta row and the body', () => {
    render(
      <PostCard
        author={{ name: 'Mira Chen', handle: '@mira' }}
        timestamp="2h"
        dateTime="2026-11-04T12:32:00Z"
        community="LLM Builders"
        onMore={() => undefined}
      >
        Hybrid retrieval beat dense-only.
      </PostCard>,
    );

    const post = screen.getByRole('article', { name: 'Post by Mira Chen' });
    expect(within(post).getByText('@mira')).toBeInTheDocument();
    expect(within(post).getByText('2h')).toHaveAttribute('datetime', '2026-11-04T12:32:00Z');
    expect(within(post).getByText('in LLM Builders')).toBeInTheDocument();
    expect(within(post).getByText('Hybrid retrieval beat dense-only.')).toBeInTheDocument();
    expect(
      within(post).getByRole('button', { name: "More options for Mira Chen's post" }),
    ).toBeInTheDocument();
  });
});

describe('ResultDelta', () => {
  it('computes the delta when it is not provided', () => {
    render(
      <ResultDelta
        source="eval · MS MARCO dev"
        metrics={[{ label: 'Recall@5', before: 0.61, after: 0.78, trend: 'better' }]}
      />,
    );

    expect(screen.getByText('Recall@5')).toBeInTheDocument();
    expect(screen.getByText('+27.9%')).toHaveClass('aic-result-delta-better');
    expect(screen.getByText('(improvement)', { exact: false })).toHaveClass('visually-hidden');
  });
});

describe('ArtifactChip', () => {
  it('renders an external link when href is set', () => {
    render(<ArtifactChip kind="paper" label="arXiv 2402.03216" href="https://arxiv.org" />);
    const link = screen.getByRole('link', {
      name: 'Paper: arXiv 2402.03216 (opens in a new tab)',
    });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});

describe('Avatar', () => {
  it('falls back to initials with the requested tone', () => {
    render(<Avatar name="Alperen Kara" tone="accent" />);
    const avatar = screen.getByRole('img', { name: 'Alperen Kara avatar' });
    expect(avatar).toHaveTextContent('AK');
    expect(avatar).toHaveClass('aic-avatar-md', 'aic-avatar-accent');
  });
});
