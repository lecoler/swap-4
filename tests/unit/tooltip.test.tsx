import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { Tooltip, computeTooltipPosition } from '../../src/shared/components/Tooltip';

describe('Tooltip', () => {
  it('shows on desktop hover and hides when the pointer leaves', async () => {
    render(
      <Tooltip label="说明" content="轻弹层内容">
        ?
      </Tooltip>,
    );

    const trigger = screen.getByRole('button', { name: '说明' });
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.mouseEnter(trigger);
    expect((await screen.findByRole('tooltip')).textContent).toBe('轻弹层内容');

    fireEvent.mouseLeave(trigger);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('renders the popover outside clipping parents', async () => {
    render(
      <div style={{ overflow: 'hidden' }}>
        <Tooltip label="说明" content="不会被裁剪">
          ?
        </Tooltip>
      </div>,
    );

    fireEvent.mouseEnter(screen.getByRole('button', { name: '说明' }));

    expect((await screen.findByRole('tooltip')).parentElement).toBe(document.body);
  });

  it('splits string content by Chinese period into display lines', async () => {
    render(
      <Tooltip label="说明" content="第一句。第二句。第三句。">
        ?
      </Tooltip>,
    );

    fireEvent.mouseEnter(screen.getByRole('button', { name: '说明' }));

    const lines = Array.from((await screen.findByRole('tooltip')).querySelectorAll('.tooltip-line'));
    expect(lines.map((line) => line.textContent)).toEqual(['第一句。', '第二句。', '第三句。']);
  });

  it('preserves explicit line breaks before sentence splitting', async () => {
    render(<Tooltip label="说明" content={'开启：第一行；\n关闭：第二行。'}>? </Tooltip>);

    fireEvent.mouseEnter(screen.getByRole('button', { name: '说明' }));

    const lines = Array.from((await screen.findByRole('tooltip')).querySelectorAll('.tooltip-line'));
    expect(lines.map((line) => line.textContent)).toEqual(['开启：第一行；', '关闭：第二行。']);
  });

  it('shows on focus and hides on blur for keyboard users', async () => {
    render(
      <Tooltip label="说明" content="键盘内容">
        ?
      </Tooltip>,
    );

    const trigger = screen.getByRole('button', { name: '说明' });

    fireEvent.focus(trigger);
    expect((await screen.findByRole('tooltip')).textContent).toBe('键盘内容');

    fireEvent.blur(trigger);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows while touch is pressed and hides when touch is released', async () => {
    render(
      <Tooltip label="说明" content="移动端内容">
        ?
      </Tooltip>,
    );

    const trigger = screen.getByRole('button', { name: '说明' });

    fireEvent.pointerDown(trigger, { pointerType: 'touch' });
    expect((await screen.findByRole('tooltip')).textContent).toBe('移动端内容');

    fireEvent.pointerUp(trigger, { pointerType: 'touch' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('does not reopen from the synthetic focus after touch release', () => {
    render(
      <Tooltip label="说明" content="移动端内容">
        ?
      </Tooltip>,
    );

    const trigger = screen.getByRole('button', { name: '说明' });

    fireEvent.pointerDown(trigger, { pointerType: 'touch' });
    fireEvent.pointerUp(trigger, { pointerType: 'touch' });
    fireEvent.focus(trigger);

    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('keeps the measured position ready when hover is followed by focus', async () => {
    render(
      <Tooltip label="说明" content="稳定定位">
        ?
      </Tooltip>,
    );

    const trigger = screen.getByRole('button', { name: '说明' });
    fireEvent.mouseEnter(trigger);
    expect((await screen.findByRole('tooltip')).getAttribute('data-position-ready')).toBe('true');

    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip').getAttribute('data-position-ready')).toBe('true');
  });

  it('places the tooltip above the trigger when bottom placement would overflow', () => {
    const position = computeTooltipPosition({
      triggerRect: { left: 100, top: 740, right: 116, bottom: 756, width: 16, height: 16 },
      viewport: { width: 390, height: 800 },
      popover: { width: 240, height: 120 },
    });

    expect(position.placement).toBe('top');
    expect(position.top).toBe(612);
    expect(position.left).toBe(100);
  });

  it('keeps an oversized tooltip inside the viewport', () => {
    const position = computeTooltipPosition({
      triggerRect: { left: 8, top: 40, right: 24, bottom: 56, width: 16, height: 16 },
      viewport: { width: 320, height: 220 },
      popover: { width: 360, height: 260 },
    });

    expect(position.left).toBe(24);
    expect(position.top).toBe(24);
    expect(position.maxHeight).toBe(172);
  });

  it('aligns a top-end tooltip to the trigger right edge', () => {
    const position = computeTooltipPosition({
      triggerRect: { left: 320, top: 740, right: 366, bottom: 772, width: 46, height: 32 },
      viewport: { width: 390, height: 800 },
      popover: { width: 240, height: 120 },
      placement: 'top-end',
    });

    expect(position.placement).toBe('top');
    expect(position.top).toBe(612);
    expect(position.left).toBe(126);
  });
});
