import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { useFastSwapSettings } from '../../src/ecosystems/evm/domains/wallet/use-fast-swap-settings';

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
}

function Host({ targetStorage }: { targetStorage: Pick<Storage, 'getItem' | 'setItem'> }) {
  const settings = useFastSwapSettings({ storage: targetStorage });
  return (
    <button
      type="button"
      aria-pressed={settings.fastSwapEnabled}
      onClick={() => settings.onFastSwapChange(!settings.fastSwapEnabled)}
    >
      极速模式
    </button>
  );
}

describe('useFastSwapSettings', () => {
  it('toggles the stored fast swap preference', () => {
    const targetStorage = storage();
    render(<Host targetStorage={targetStorage} />);

    const button = screen.getByRole('button', { name: '极速模式' });
    expect(button.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });
});
