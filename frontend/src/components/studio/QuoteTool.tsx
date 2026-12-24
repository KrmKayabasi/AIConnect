import { useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { StudioDialog } from './StudioDialog';

const palettes = [
  { name: 'Orbit', bg: '#101539', ink: '#f5f8ff', sun: '#80bbff', edge: '#4740b3' },
  { name: 'Apricot', bg: '#fff0da', ink: '#532243', sun: '#ff935c', edge: '#ea6590' },
  { name: 'Lagoon', bg: '#063a46', ink: '#ecfffb', sun: '#6de5c9', edge: '#147c92' },
  { name: 'Paper', bg: '#fffdfa', ink: '#242437', sun: '#4a49db', edge: '#eceafa' },
];
function linesFor(c: CanvasRenderingContext2D, text: string) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/u)) {
    if (line && c.measureText(line + ' ' + word).width > 1020) {
      lines.push(line);
      line = '';
    }
    if (line) line += ' ';
    for (const ch of word) {
      if (c.measureText(line + ch).width > 1020) {
        lines.push(line);
        line = '';
      }
      line += ch;
    }
  }
  return [...lines, line];
}
function paint(
  canvas: HTMLCanvasElement,
  palette: (typeof palettes)[number],
  text: string,
  name: string,
  title: string,
) {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.fillStyle = palette.bg;
  c.fillRect(0, 0, 1200, 900);
  const glow = c.createRadialGradient(1120, 20, 0, 1120, 20, 580);
  glow.addColorStop(0, palette.edge + 'ad');
  glow.addColorStop(1, palette.edge + '00');
  c.fillStyle = glow;
  c.fillRect(0, 0, 1200, 900);
  c.strokeStyle = palette.sun + '80';
  c.lineWidth = 2;
  for (let r = 0; r < 3; r++) {
    c.beginPath();
    c.ellipse(1055, 80, 160 + r * 65, 40 + r * 16, -0.35, 0, Math.PI * 2);
    c.stroke();
  }
  c.fillStyle = palette.sun;
  c.beginPath();
  c.arc(1050, 81, 32, 0, Math.PI * 2);
  c.fill();
  c.font = 'bold 174px Georgia, serif';
  c.fillText('“', 78, 185);
  let size = 74,
    lines: string[];
  do {
    c.font = size + 'px Georgia, serif';
    lines = linesFor(c, text);
    if (lines.length * size * 1.24 <= 520) break;
    size -= 2;
  } while (size >= 22);
  c.fillStyle = palette.ink;
  lines.forEach((line, i) =>
    c.fillText(line, 90, 434 + (i - (lines.length - 1) / 2) * size * 1.24 + size * 0.33),
  );
  c.fillRect(90, 730, 1020, 2);
  c.font = 'bold 34px Arial';
  c.fillText(name, 90, 793, 760);
  c.font = '26px Arial';
  c.fillText(title, 90, 840, 1020);
  c.font = 'bold 30px Arial';
  c.textAlign = 'right';
  c.fillText('AI Connect', 1110, 792);
  c.textAlign = 'left';
}
export function QuoteTool({
  root,
  title,
  author,
}: {
  root: RefObject<HTMLElement | null>;
  title: string;
  author: string;
}) {
  const [mark, setMark] = useState<{ text: string; left: number; top: number }>();
  const [quote, setQuote] = useState('');
  const [palette, setPalette] = useState(palettes[0]);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    function check() {
      const sel = window.getSelection();
      if (
        !sel?.rangeCount ||
        sel.isCollapsed ||
        !root.current?.contains(sel.getRangeAt(0).commonAncestorContainer)
      ) {
        setMark(undefined);
        return;
      }
      const r = sel.getRangeAt(0).getBoundingClientRect();
      const text = sel.toString().trim();
      setMark(
        text && r.bottom > 0 && r.top < innerHeight
          ? {
              text,
              left: Math.max(98, Math.min(innerWidth - 98, r.left + r.width / 2)),
              top: r.top < 64 ? Math.min(innerHeight - 52, r.bottom + 8) : r.top - 48,
            }
          : undefined,
      );
    }
    document.addEventListener('selectionchange', check);
    window.addEventListener('scroll', check, true);
    window.addEventListener('resize', check);
    return () => {
      document.removeEventListener('selectionchange', check);
      window.removeEventListener('scroll', check, true);
      window.removeEventListener('resize', check);
    };
  }, [root]);
  useEffect(() => {
    if (quote && ref.current) paint(ref.current, palette, quote, author, title);
  }, [quote, palette, author, title]);
  return (
    <>
      {mark && !quote && (
        <button
          className="quote-pin"
          style={{ top: mark.top, left: mark.left }}
          type="button"
          disabled={mark.text.length > 360}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            setQuote(mark.text);
            window.getSelection()?.removeAllRanges();
          }}
        >
          {mark.text.length > 360 ? 'Select up to 360 chars' : '“  Create quote'}
        </button>
      )}
      {quote && (
        <StudioDialog label="Quote card" className="quote-room" close={() => setQuote('')}>
          <h2>Quote card</h2>
          <canvas
            width="1200"
            height="900"
            ref={ref}
            role="img"
            aria-label={quote + ' — ' + author}
          />
          <div className="quote-tools">
            {palettes.map((p) => (
              <button
                key={p.name}
                type="button"
                title={p.name}
                aria-label={p.name}
                aria-pressed={palette === p}
                style={{ background: 'linear-gradient(135deg,' + p.bg + ' 48%,' + p.sun + ' 51%)' }}
                onClick={() => setPalette(p)}
              />
            ))}
            <button
              type="button"
              className="btn btn-outline-primary"
              onClick={() => {
                const a = document.createElement('a');
                a.download = 'aiconnect-quote.png';
                a.href = ref.current!.toDataURL();
                a.click();
              }}
            >
              Save PNG
            </button>
            <QuotePost canvas={ref} />
          </div>
        </StudioDialog>
      )}
    </>
  );
}

function QuotePost({ canvas }: { canvas: RefObject<HTMLCanvasElement | null> }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  function post() {
    const current = canvas.current;
    if (!current || busy) return;
    setBusy(true);
    fail(false);
    current.toBlob((blob) => {
      if (!current.isConnected) return;
      if (!blob) {
        setBusy(false);
        fail(true);
        return;
      }
      const quoteImage = new File([blob], 'aiconnect-quote.png', { type: 'image/png' });
      navigate('/posts/new', { state: { quoteImage } });
    }, 'image/png');
  }
  return (
    <>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={post}>
        {busy ? 'Preparing…' : 'Post'}
      </button>
      {failed && <span role="alert">Could not create the image. Try again.</span>}
    </>
  );
}
