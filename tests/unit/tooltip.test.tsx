import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { Tooltip } from '../../src/ecosystems/evm/components/Tooltip';

describe('Tooltip', () => {
  it('shows on desktop hover and hides when the pointer leaves', () => {
    render(
      <Tooltip label="说明" content="轻弹层内容">
        ?
      </Tooltip>,
    );

    const trigger = screen.getByRole('button', { name: '说明' });
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe('轻弹层内容');

    fireEvent.mouseLeave(trigger);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('renders the popover outside clipping parents', () => {
    render(
      <div style={{ overflow: 'hidden' }}>
        <Tooltip label="说明" content="不会被裁剪">
          ?
        </Tooltip>
      </div>,
    );

    fireEvent.mouseEnter(screen.getByRole('button', { name: '说明' }));

    expect(screen.getByRole('tooltip').parentElement).toBe(document.body);
  });

  it('splits string content by Chinese period into display lines', () => {
    render(
      <Tooltip label="说明" content="第一句。第二句。第三句。">
        ?
      </Tooltip>,
    );

    fireEvent.mouseEnter(screen.getByRole('button', { name: '说明' }));

    const lines = Array.from(screen.getByRole('tooltip').querySelectorAll('.tooltip-line'));
    expect(lines.map((line) => line.textContent)).toEqual(['第一句。', '第二句。', '第三句。']);
  });

  it('shows on focus and hides on blur for keyboard users', () => {
    render(
      <Tooltip label="说明" content="键盘内容">
        ?
      </Tooltip>,
    );

    const trigger = screen.getByRole('button', { name: '说明' });

    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe('键盘内容');

    fireEvent.blur(trigger);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows while touch is pressed and hides when touch is released', () => {
    render(
      <Tooltip label="说明" content="移动端内容">
        ?
      </Tooltip>,
    );

    const trigger = screen.getByRole('button', { name: '说明' });

    fireEvent.pointerDown(trigger, { pointerType: 'touch' });
    expect(screen.getByRole('tooltip').textContent).toBe('移动端内容');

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
});
