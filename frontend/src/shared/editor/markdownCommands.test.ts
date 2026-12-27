import { describe, expect, it } from 'vitest';
import {
  applyEdit,
  bold,
  code,
  heading,
  image,
  link,
  list,
  replaceText,
  table,
  type MarkdownCommand,
} from './markdownCommands';

/** Runs a command on a text where « and » mark the selection, and marks the new one. */
function run(command: MarkdownCommand, marked: string): string {
  const start = marked.indexOf('«');
  const end = marked.indexOf('»') - 1;
  const field = document.createElement('textarea');
  document.body.append(field);
  field.value = marked.replace(/[«»]/g, '');
  applyEdit(field, command(field.value, start, end));
  const { value, selectionStart, selectionEnd } = field;
  field.remove();
  return `${value.slice(0, selectionStart)}«${value.slice(selectionStart, selectionEnd)}»${value.slice(selectionEnd)}`;
}

describe('Markdown commands', () => {
  it.each([
    ['bold on', bold, 'a «word» b', 'a **«word»** b'],
    ['bold off', bold, 'a **«word»** b', 'a «word» b'],
    ['bold without a selection', bold, 'a «»', 'a **«bold text»**'],
    ['heading', heading, 'one\ntw«»o', 'one\n## two«»'],
    ['smaller heading', heading, '## tw«»o', '### two«»'],
    ['heading off', heading, '### tw«»o', 'two«»'],
    ['list on', list, '«one\ntwo»', '«- one\n- two»'],
    ['list off', list, '«- one\n- two»', '«one\ntwo»'],
    ['link from words', link, '«docs»', '[docs](«https://»)'],
    ['link from an address', link, '«https://x.test»', '[«link text»](https://x.test)'],
    ['inline code', code, 'use «seed» here', 'use `«seed»` here'],
    ['code block', code, 'a\n\n«»', 'a\n\n```\n«code»\n```\n'],
  ])('%s', (_name, command, before, after) => {
    expect(run(command, before)).toBe(after);
  });

  it('puts tables and images in a paragraph of their own', () => {
    expect(run(table, 'text«»')).toMatch(/^text\n\n\| «Metric» \|/);
    expect(run(image('media:1', 'a [b]'), 'text«»')).toBe('text\n\n![a  b](media:1)\n\n«»');
    expect(run(image('media:1', ''), 'one«»\n\ntwo')).toBe('one\n\n![](media:1)\n\n«»two');
  });

  it('swaps an image target without moving or selecting anything', () => {
    const field = document.createElement('textarea');
    field.value = 'x ![](a) tail';
    // Right behind the image, where the browser would select the new target.
    field.setSelectionRange(8, 8);
    expect(replaceText(field, '](a)', '](media:123)')).toBe(true);
    expect(field.value).toBe('x ![](media:123) tail');
    expect([field.selectionStart, field.selectionEnd]).toEqual([16, 16]);
    expect(replaceText(field, '](a)', '](b)')).toBe(false);
  });
});
