import { useState } from 'preact/hooks';
import { t } from '../i18n';
import type { Token } from '../routefi/types';
import { resolveTokenMetadata } from '../tokens/token-metadata';

interface ImportTokenDialogProps {
  chainId: number;
  open: boolean;
  onClose: () => void;
  onImported: (token: Token) => void;
}

export function ImportTokenDialog(props: ImportTokenDialogProps) {
  const [address, setAddress] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  if (!props.open) return null;

  const importToken = async () => {
    setPending(true);
    setError('');
    try {
      const token = await resolveTokenMetadata(props.chainId, address);
      props.onImported(token);
      setAddress('');
      props.onClose();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : t('tokenSelector.importFailed'));
    } finally {
      setPending(false);
    }
  };

  return (
    <div class="dialog-backdrop" role="dialog" aria-label={t('tokenSelector.importToken')}>
      <div class="dialog">
        <div class="dialog-header">
          <h2>{t('tokenSelector.importToken')}</h2>
          <button class="icon-button" type="button" aria-label={t('tokenSelector.close')} onClick={props.onClose}>
            ×
          </button>
        </div>
        <label class="field">
          <span class="muted">{t('tokenSelector.contractAddress')}</span>
          <input
            value={address}
            placeholder="0x..."
            onInput={(event) => setAddress(event.currentTarget.value)}
          />
        </label>
        <div class="error">{t('tokenSelector.importRisk')}</div>
        {error ? <div class="error">{error}</div> : null}
        <div class="dialog-actions">
          <button class="button primary" type="button" disabled={pending} onClick={importToken}>
            {pending ? t('tokenSelector.importing') : t('tokenSelector.importConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
