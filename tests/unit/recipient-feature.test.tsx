import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/preact';
import { getAddress, zeroAddress } from 'viem';
import { RecipientField, validateRecipientAddress } from '../../src/ecosystems/evm/features/swap/recipient/recipient-feature';

describe('validateRecipientAddress', () => {
  it('normalizes a valid address to checksum form', () => {
    const raw = '0x898864d54b54ed56c5a023484ee7d83361b7ec5b';
    expect(validateRecipientAddress(` ${raw} `)).toEqual({ normalized: getAddress(raw) });
  });

  it('rejects empty, malformed and zero addresses', () => {
    expect(validateRecipientAddress('')).toEqual({ error: 'required' });
    expect(validateRecipientAddress('0x1234')).toEqual({ error: 'invalidAddress' });
    expect(validateRecipientAddress(zeroAddress)).toEqual({ error: 'zeroAddress' });
  });

  it('uses the current wallet without focusing the input automatically', () => {
    const wallet = getAddress('0x898864d54b54ed56c5a023484ee7d83361b7ec5b');
    let received: string | undefined;
    render(<RecipientField walletAddress={wallet} onRecipientChange={(value) => { received = value; }} />);
    const input = screen.getByRole('textbox', { name: '接收地址' }) as HTMLInputElement;
    expect(document.activeElement).not.toBe(input);
    fireEvent.click(screen.getByRole('button', { name: '使用当前钱包' }));
    expect(input.value).toBe(wallet);
    expect(received).toBe(wallet);
  });
});
