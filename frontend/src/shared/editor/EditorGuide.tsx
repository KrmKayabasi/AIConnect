import { SectionArt } from '@/components/motion/SectionArt';
const EXAMPLES: [string, string][] = [
  ['## Results', 'A heading'],
  ['**80 ms**', 'Bold text'],
  ['- Batch size 32', 'A list item'],
  ['[the paper](https://…)', 'A link'],
  ['`seed=42`', 'Code'],
];

export interface EditorGuideProps {
  noun: string;
  note?: string;
}

/** Fills the empty preview: what will appear there and how to type it. */
export function EditorGuide({ noun, note }: EditorGuideProps) {
  return (
    <div className="aic-editor-guide">
      <SectionArt model="pages" />
      <h2>Your {noun} appears here as you write</h2>
      <p>Use the buttons above your text, or type Markdown yourself.</p>
      <dl>
        {EXAMPLES.map(([source, meaning]) => (
          <div key={source}>
            <dt>
              <code>{source}</code>
            </dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
      {note ? <p>{note}</p> : null}
    </div>
  );
}
