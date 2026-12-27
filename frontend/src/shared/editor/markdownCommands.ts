/** One change to a text: replace [from, to) by `text`, then select [selectFrom, selectTo). */
export interface TextEdit {
  from: number;
  to: number;
  text: string;
  selectFrom: number;
  selectTo: number;
}

export type MarkdownCommand = (value: string, start: number, end: number) => TextEdit;

/** Puts `mark` around the selection, or takes it away when it is already there. */
function wrap(mark: string, placeholder: string): MarkdownCommand {
  const size = mark.length;
  return (value, start, end) => {
    const selected = value.slice(start, end);
    if (value.slice(start - size, start) === mark && value.slice(end, end + size) === mark) {
      return {
        from: start - size,
        to: end + size,
        text: selected,
        selectFrom: start - size,
        selectTo: end - size,
      };
    }
    const inner = selected || placeholder;
    return {
      from: start,
      to: end,
      text: `${mark}${inner}${mark}`,
      selectFrom: start + size,
      selectTo: start + size + inner.length,
    };
  };
}

function linesAround(value: string, start: number, end: number) {
  const from = value.lastIndexOf('\n', start - 1) + 1;
  const next = value.indexOf('\n', end);
  return { from, to: next === -1 ? value.length : next };
}

export const bold = wrap('**', 'bold text');
export const italic = wrap('_', 'italic text');

/** Heading, then smaller heading, then plain text again. */
export const heading: MarkdownCommand = (value, start) => {
  const { from, to } = linesAround(value, start, start);
  const line = value.slice(from, to);
  const text = line.replace(/^#{1,6}\s+/, '');
  const mark = line.startsWith('## ') ? '### ' : line.startsWith('### ') ? '' : '## ';
  const next = mark + (text || (mark ? 'Heading' : ''));
  return {
    from,
    to,
    text: next,
    selectFrom: text ? from + next.length : from + mark.length,
    selectTo: from + next.length,
  };
};

export const list: MarkdownCommand = (value, start, end) => {
  const { from, to } = linesAround(value, start, end);
  const lines = value.slice(from, to).split('\n');
  const isList = lines.every((line) => /^\s*[-*] /.test(line));
  const text = lines
    .map((line) => (isList ? line.replace(/^(\s*)[-*] /, '$1') : `- ${line}`))
    .join('\n');
  const caret = from + text.length;
  return { from, to, text, selectFrom: lines.length > 1 ? from : caret, selectTo: caret };
};

export const link: MarkdownCommand = (value, start, end) => {
  const selected = value.slice(start, end);
  const isUrl = /^https?:\/\/\S+$/.test(selected);
  const label = isUrl || !selected ? 'link text' : selected;
  const url = isUrl ? selected : 'https://';
  // Select what is still missing: the words for a pasted address, else the address.
  const selectFrom = isUrl ? start + 1 : start + label.length + 3;
  return {
    from: start,
    to: end,
    text: `[${label}](${url})`,
    selectFrom,
    selectTo: selectFrom + (isUrl ? label.length : url.length),
  };
};

/** Replaces the selection by a block with one blank line above and below. */
function block(text: string, selectOffset: number, selectLength: number): MarkdownCommand {
  return (value, start, end) => {
    const before = value.slice(0, start);
    const after = value.slice(end);
    const above = !before.trim()
      ? ''
      : before.endsWith('\n\n')
        ? ''
        : before.endsWith('\n')
          ? '\n'
          : '\n\n';
    const below = !after
      ? '\n'
      : after.startsWith('\n\n')
        ? ''
        : after.startsWith('\n')
          ? '\n'
          : '\n\n';
    const selectFrom = start + above.length + selectOffset;
    return {
      from: start,
      to: end,
      text: above + text + below,
      selectFrom,
      selectTo: selectFrom + selectLength,
    };
  };
}

export const code: MarkdownCommand = (value, start, end) => {
  const selected = value.slice(start, end);
  const { from, to } = linesAround(value, start, end);
  if (selected.includes('\n') || !value.slice(from, to).trim()) {
    const inner = selected || 'code';
    return block(`\`\`\`\n${inner}\n\`\`\``, 4, inner.length)(value, start, end);
  }
  return wrap('`', 'code')(value, start, end);
};

export const table = block(
  '| Metric | Before | After |\n| --- | --- | --- |\n| Latency | 120 ms | 80 ms |',
  2,
  'Metric'.length,
);

/** An image on its own line, with the caret below it. Brackets in the text would end it early. */
export function image(target: string, alt: string): MarkdownCommand {
  const text = `![${alt.replace(/[[\]\n]/g, ' ').trim()}](${target})`;
  return (value, start, end) => {
    const edit = block(text, 0, 0)(value, start, end);
    // The next words start a new paragraph, also when the blank line was already there.
    const added = end === value.length ? `${edit.text}\n` : edit.text;
    const caret = edit.from + added.length + (value.startsWith('\n\n', end) ? 2 : 0);
    return { ...edit, text: added, selectFrom: caret, selectTo: caret };
  };
}

/** Applies an edit to a textarea so that the browser's own undo still works where it can. */
export function applyEdit(field: HTMLTextAreaElement, edit: TextEdit): void {
  field.focus();
  field.setSelectionRange(edit.from, edit.to);
  const done =
    typeof document.execCommand === 'function' &&
    document.execCommand(edit.text ? 'insertText' : 'delete', false, edit.text);
  if (!done) {
    field.setRangeText(edit.text, edit.from, edit.to, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  field.setSelectionRange(edit.selectFrom, edit.selectTo);
}

/** Swaps every `search` in the field and keeps the caret on its text. False when not there. */
export function replaceText(field: HTMLTextAreaElement, search: string, next: string): boolean {
  const parts = field.value.split(search);
  if (parts.length === 1) {
    return false;
  }
  // The browser's own "preserve" would select the new text when the caret touches it.
  const moved = (position: number) => {
    const before = field.value.slice(0, position).split(search).length - 1;
    return position + before * (next.length - search.length);
  };
  const start = moved(field.selectionStart);
  const end = moved(field.selectionEnd);
  field.setRangeText(parts.join(next), 0, field.value.length);
  field.setSelectionRange(start, end);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
