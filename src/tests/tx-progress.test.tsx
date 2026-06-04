import { render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { TxProgress } from '../components/TxProgress';

describe('TxProgress', () => {
  it('links submitted transaction hashes to the chain block explorer', () => {
    render(
      <TxProgress
        chainId={56}
        status="交易已提交"
        hash="0x3333333333333333333333333333333333333333333333333333333333333333"
      />,
    );

    const link = screen.getByRole('link', { name: '在区块浏览器查看交易' });
    expect(link.getAttribute('href')).toBe(
      'https://bscscan.com/tx/0x3333333333333333333333333333333333333333333333333333333333333333',
    );
    expect(link.textContent).toContain('0x3333...33333333');
    expect(link.querySelector('.explorer-link-icon')).toBeTruthy();
  });
});
