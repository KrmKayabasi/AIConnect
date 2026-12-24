import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useFileDrop } from './useFileDrop';

const png = new File(['x'], 'chart.png', { type: 'image/png' });
const pdf = new File(['x'], 'paper.pdf', { type: 'application/pdf' });

function Target(props: Parameters<typeof useFileDrop>[0]) {
  const { dragging, dropProps, onPaste } = useFileDrop(props);
  return (
    <>
      <div data-testid="target" data-dragging={dragging} {...dropProps} onPaste={onPaste} />
      <input aria-label="Elsewhere" />
    </>
  );
}

const clipboard = (files: File[], text = '') => ({
  clipboardData: { files, types: ['Files'], getData: () => text },
});

describe('useFileDrop', () => {
  it('takes dropped files and marks the target while they are over it', () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} />);
    const target = screen.getByTestId('target');

    fireEvent.dragOver(target, { dataTransfer: { types: ['Files'] } });
    expect(target).toHaveAttribute('data-dragging', 'true');
    fireEvent.drop(target, { dataTransfer: { types: ['Files'], files: [png] } });
    expect(target).toHaveAttribute('data-dragging', 'false');
    expect(onFiles).toHaveBeenCalledWith([png]);
  });

  it('ignores drags that are not files, such as reordering tiles', () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} />);
    const target = screen.getByTestId('target');

    fireEvent.dragOver(target, { dataTransfer: { types: ['application/x-aic-tile'] } });
    fireEvent.drop(target, { dataTransfer: { types: ['application/x-aic-tile'], files: [] } });
    expect(target).toHaveAttribute('data-dragging', 'false');
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('pastes pictures, also when a copied file brings its name, but leaves text alone', () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} />);
    const target = screen.getByTestId('target');

    fireEvent.paste(target, clipboard([png]));
    fireEvent.paste(target, clipboard([png], 'chart.png'));
    expect(onFiles).toHaveBeenCalledTimes(2);

    // Office apps add a picture of the text; a PDF is not a picture.
    const text = createEvent.paste(target, clipboard([png], 'Quarterly results'));
    fireEvent(target, text);
    fireEvent.paste(target, clipboard([pdf]));
    expect(text.defaultPrevented).toBe(false);
    expect(onFiles).toHaveBeenCalledTimes(2);
  });

  it('takes a paste anywhere on the page only when asked to, once, and never while disabled', () => {
    const onFiles = vi.fn();
    const { rerender } = render(<Target onFiles={onFiles} />);
    fireEvent.paste(screen.getByLabelText('Elsewhere'), clipboard([png]));
    expect(onFiles).not.toHaveBeenCalled();

    rerender(<Target onFiles={onFiles} pastePage />);
    fireEvent.paste(screen.getByLabelText('Elsewhere'), clipboard([png]));
    fireEvent.paste(screen.getByTestId('target'), clipboard([png]));
    expect(onFiles).toHaveBeenCalledTimes(2);

    rerender(<Target onFiles={onFiles} pastePage disabled />);
    fireEvent.paste(screen.getByLabelText('Elsewhere'), clipboard([png]));
    fireEvent.drop(screen.getByTestId('target'), {
      dataTransfer: { types: ['Files'], files: [png] },
    });
    expect(onFiles).toHaveBeenCalledTimes(2);
  });
});
