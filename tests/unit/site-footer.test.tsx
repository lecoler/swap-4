import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { SiteFooter } from '../../src/shared/components/SiteFooter';

describe('SiteFooter', () => {
  it('renders compact community links that open externally', () => {
    render(<SiteFooter />);

    const telegram = screen.getByRole('link', { name: '打开 Telegram' });
    const x = screen.getByRole('link', { name: '打开 X' });
    const certik = screen.getByRole('link', { name: '打开 CertiK' });
    expect(telegram.getAttribute('href')).toBe('https://t.me/MuskSwapFinance');
    expect(x.getAttribute('href')).toBe('https://x.com/MuskSwapClub');
    expect(certik.getAttribute('href')).toBe('https://skynet.certik.com/projects/muskswapclub');
    expect(certik.querySelector('img')?.getAttribute('src')).toBe('/assets/icons/footer/certik.png');
    expect(telegram.getAttribute('target')).toBe('_blank');
    expect(telegram.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('shows the current node id and latency in the status tooltip', () => {
    render(<SiteFooter nodeStatus={{ id: '56-http-backup-node', latencyMs: 428 }} />);

    const trigger = screen.getByRole('button', { name: '当前节点' });
    expect(trigger.querySelector('.site-footer-node-dot.fast')).toBeTruthy();
    fireEvent.mouseEnter(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('当前节点');
    expect(tooltip.textContent).toContain('飞快');
    expect(tooltip.textContent).toContain('428 ms');
    expect(tooltip.textContent).toContain('56-http-backup-node');
    expect(tooltip.textContent).not.toContain('RouteFi');
    expect(tooltip.textContent).not.toContain('询价节点');
  });

  it('keeps the node tooltip open after a touch tap and closes it on an outside tap', async () => {
    render(
      <div>
        <SiteFooter nodeStatus={{ id: '56-http-backup-node', latencyMs: 428 }} />
        <button type="button">外部</button>
      </div>,
    );

    const trigger = screen.getByRole('button', { name: '当前节点' });
    fireEvent.pointerDown(trigger, { pointerType: 'touch' });
    fireEvent.focus(trigger);
    fireEvent.pointerUp(trigger, { pointerType: 'touch' });
    await waitFor(() => expect(screen.getByRole('tooltip')).toBeTruthy());

    fireEvent.pointerDown(screen.getByRole('button', { name: '外部' }), { pointerType: 'touch' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });
});
