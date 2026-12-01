import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownContent, safeMarkdownUrl } from './index';

function loadXssPayloads(): string {
  const candidate = [
    resolve(process.cwd(), '../tests/security/xss_payloads.txt'),
    resolve(process.cwd(), 'tests/security/xss_payloads.txt'),
  ].find((path) => existsSync(path));
  if (!candidate) {
    throw new Error('Could not locate tests/security/xss_payloads.txt');
  }
  return readFileSync(candidate, 'utf8');
}

const XSS_PAYLOADS_RAW = loadXssPayloads();

const XSS_PAYLOAD_LINES = XSS_PAYLOADS_RAW.split(/\r?\n/).filter((line) => line.length > 0);

function assertDomSafe(container: HTMLElement) {
  expect(
    container.querySelectorAll('script, iframe, svg, object, embed, style, link, meta'),
  ).toHaveLength(0);

  const elements = container.querySelectorAll('*');
  for (const element of elements) {
    for (const attr of Array.from(element.attributes)) {
      expect(attr.name).not.toMatch(/^on/i);
      if (attr.name === 'href') {
        expect(attr.value).not.toMatch(/^(javascript|data|vbscript):/i);
        expect(attr.value).toMatch(/^(https?:\/\/|mailto:)/i);
      }
      if (attr.name === 'src') {
        expect(attr.value).not.toMatch(/^(javascript|data|vbscript|mailto):/i);
        expect(attr.value).toMatch(/^https?:\/\//i);
      }
    }
  }
}

describe('MarkdownContent & safeMarkdownUrl (NFR-04 / FR-23)', () => {
  it('loads all 26 lines of tests/security/xss_payloads.txt and skips every unsafe tag, handler, and URL target', () => {
    expect(XSS_PAYLOAD_LINES).toHaveLength(26);

    for (const line of XSS_PAYLOAD_LINES) {
      const { container, unmount } = render(<MarkdownContent content={line} />);
      assertDomSafe(container);
      unmount();
    }

    const { container } = render(<MarkdownContent content={XSS_PAYLOAD_LINES.join('\n\n')} />);
    assertDomSafe(container);
  });

  it('preserves benign text and technical comparisons safely', () => {
    const { container } = render(
      <MarkdownContent
        content={
          'a perfectly ordinary comment with no markup\n\n`List<int>` and a < b in Python\n\njavascript:alert(1) in the middle of a sentence'
        }
      />,
    );

    assertDomSafe(container);
    expect(screen.getByText(/a perfectly ordinary comment with no markup/)).toBeInTheDocument();
    expect(screen.getByText('List<int>')).toBeInTheDocument();
    expect(screen.getByText(/and a < b in Python/)).toBeInTheDocument();
    expect(
      screen.getByText(/javascript:alert\(1\) in the middle of a sentence/),
    ).toBeInTheDocument();
    expect(container.querySelectorAll('a')).toHaveLength(0);
  });

  it('allows only http, https, and mailto links and http/https images', () => {
    const markdown = [
      '[HTTPS link](https://example.com/docs)',
      '[HTTP link](http://example.com/guide)',
      '[Email link](mailto:team@example.com)',
      '[JS link](javascript:alert(1))',
      '[Data link](data:text/html,<script>alert(1)</script>)',
      '[Relative link](/internal/admin)',
      '[Protocol-relative](//evil.example/x)',
      '![Safe diagram](https://cdn.example.com/chart.png)',
      '![Data img](data:image/png;base64,AAAA)',
      '![Mailto img](mailto:team@example.com)',
    ].join('\n\n');

    const { container } = render(<MarkdownContent content={markdown} />);
    assertDomSafe(container);

    const httpsLink = screen.getByRole('link', { name: 'HTTPS link' });
    expect(httpsLink).toHaveAttribute('href', 'https://example.com/docs');
    expect(httpsLink).toHaveAttribute('target', '_blank');
    expect(httpsLink).toHaveAttribute('rel', 'noopener noreferrer');

    const httpLink = screen.getByRole('link', { name: 'HTTP link' });
    expect(httpLink).toHaveAttribute('href', 'http://example.com/guide');

    const mailLink = screen.getByRole('link', { name: 'Email link' });
    expect(mailLink).toHaveAttribute('href', 'mailto:team@example.com');
    expect(mailLink).not.toHaveAttribute('target');

    expect(screen.queryByRole('link', { name: 'JS link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Data link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Relative link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Protocol-relative' })).not.toBeInTheDocument();

    const safeImg = screen.getByRole('img', { name: 'Safe diagram' });
    expect(safeImg).toHaveAttribute('src', 'https://cdn.example.com/chart.png');
    expect(screen.queryByRole('img', { name: 'Data img' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Mailto img' })).not.toBeInTheDocument();
  });

  it('rejects control characters and invalid URLs in safeMarkdownUrl', () => {
    expect(safeMarkdownUrl(' https://example.com/a ')).toBe('https://example.com/a');
    expect(safeMarkdownUrl('mailto:hi@example.com')).toBe('mailto:hi@example.com');
    expect(safeMarkdownUrl('javascript:alert(1)')).toBe('');
    expect(safeMarkdownUrl('java\nscript:alert(1)')).toBe('');
    expect(safeMarkdownUrl('https://example.com/\u0007')).toBe('');
    expect(safeMarkdownUrl('mailto:hi@example.com', 'src')).toBe('');
    expect(safeMarkdownUrl('/relative/path')).toBe('');
  });

  it('renders GFM tables, code blocks, and optional emptyPlaceholder cleanly', () => {
    render(
      <MarkdownContent
        content={'| Model | Score |\n|---|---|\n| Nano | 92 |\n\n```python\nprint("ok")\n```'}
      />,
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('print("ok")')).toBeInTheDocument();

    render(<MarkdownContent content="   " emptyPlaceholder="Nothing to preview yet." />);
    expect(screen.getByText('Nothing to preview yet.')).toBeInTheDocument();
  });
});
