import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { CodeIcon, ImageIcon, LinkIcon, ListIcon, TableIcon } from '@/components/ui';
import {
  bold,
  code,
  heading,
  italic,
  link,
  list,
  table,
  type MarkdownCommand,
} from './markdownCommands';

const COMMANDS: { label: string; hint: string; glyph: ReactNode; command: MarkdownCommand }[] = [
  { label: 'Heading', hint: 'Heading', glyph: <b>H</b>, command: heading },
  { label: 'Bold', hint: 'Bold (Ctrl or ⌘ B)', glyph: <b>B</b>, command: bold },
  { label: 'Italic', hint: 'Italic (Ctrl or ⌘ I)', glyph: <i>I</i>, command: italic },
  { label: 'Link', hint: 'Link (Ctrl or ⌘ K)', glyph: <LinkIcon />, command: link },
  { label: 'List', hint: 'List', glyph: <ListIcon />, command: list },
  { label: 'Code', hint: 'Code', glyph: <CodeIcon />, command: code },
  { label: 'Table', hint: 'Table', glyph: <TableIcon />, command: table },
];

export interface MarkdownToolbarProps {
  disabled: boolean;
  imageOpen: boolean;
  onCommand: (command: MarkdownCommand) => void;
  onImage: () => void;
}

/** Formatting buttons above the text. One tab stop; the arrow keys move between the buttons. */
export function MarkdownToolbar({ disabled, imageOpen, onCommand, onImage }: MarkdownToolbarProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(rootRef.current?.querySelectorAll('button') ?? []);
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowRight: (at + 1) % buttons.length,
      ArrowLeft: (at - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key];
    if (next === undefined || at === -1) {
      return;
    }
    event.preventDefault();
    buttons.forEach((button, index) => {
      button.tabIndex = index === next ? 0 : -1;
    });
    buttons[next].focus();
  };

  return (
    <div
      ref={rootRef}
      role="toolbar"
      aria-label="Formatting"
      className="aic-editor-tools"
      onKeyDown={handleKeyDown}
    >
      {COMMANDS.map(({ label, hint, glyph, command }, index) => (
        <button
          key={label}
          type="button"
          tabIndex={index === 0 ? 0 : -1}
          aria-label={label}
          title={hint}
          disabled={disabled}
          // Keeps the selection in the text while the button is pressed.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onCommand(command)}
        >
          {glyph}
        </button>
      ))}
      <button
        type="button"
        tabIndex={-1}
        className="aic-editor-tools-image"
        aria-label="Image"
        aria-haspopup="dialog"
        aria-expanded={imageOpen}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onImage}
      >
        <ImageIcon size={18} />
        <span>Image</span>
      </button>
    </div>
  );
}
