import { getAddress, zeroAddress, type Address } from 'viem';
import { useState } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import './recipient-feature.css';

export type RecipientInputError = 'required' | 'invalidAddress' | 'zeroAddress' | 'moduleError';

export function validateRecipientAddress(raw: string): { normalized?: Address; error?: RecipientInputError } {
  const value = raw.trim();
  if (!value) return { error: 'required' };
  try {
    const normalized = getAddress(value);
    if (normalized === zeroAddress) return { error: 'zeroAddress' };
    return { normalized };
  } catch {
    return { error: 'invalidAddress' };
  }
}

function errorMessage(error?: RecipientInputError): string {
  if (error === 'zeroAddress') return t('The zero address cannot receive tokens');
  if (error === 'invalidAddress') return t('Invalid recipient address');
  if (error === 'moduleError') return t('Recipient validation failed to load');
  return t('Enter a valid recipient address');
}

interface RecipientFieldProps {
  walletAddress?: string;
  disabled?: boolean;
  onRecipientChange: (normalized?: Address) => void;
}

export function RecipientField(props: RecipientFieldProps) {
  const [raw, setRaw] = useState('');
  const [error, setError] = useState<RecipientInputError | undefined>('required');
  const errorId = 'swap-recipient-error';
  const update = (value: string) => {
    const result = validateRecipientAddress(value);
    setRaw(value);
    setError(result.error);
    props.onRecipientChange(result.normalized);
  };
  return (
    <div class="swap-recipient-field">
      <div class="swap-recipient-heading">
        <label for="swap-recipient-address">{t('Recipient address')}</label>
        <button
          type="button"
          class="swap-recipient-wallet-button"
          disabled={props.disabled || !props.walletAddress}
          onClick={() => props.walletAddress && update(props.walletAddress)}
        >
          {t('Use current wallet')}
        </button>
      </div>
      <input
        id="swap-recipient-address"
        type="text"
        value={raw}
        maxLength={64}
        disabled={props.disabled}
        placeholder="0x..."
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellcheck={false}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        onInput={(event) => update(event.currentTarget.value)}
      />
      {error ? <p id={errorId} class="swap-recipient-error" role="alert">{errorMessage(error)}</p> : null}
    </div>
  );
}
