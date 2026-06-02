import { useState } from 'preact/hooks';
import { t } from '../i18n';
import type { Token } from '../routefi/types';
import { resolveTokenMetadata } from '../tokens/token-metadata';
import { BaseDialog } from './BaseDialog';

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
    <BaseDialog open={props.open} title={t('tokenSelector.importToken')} closeLabel={t('tokenSelector.close')} onClose={props.onClose}>
      <label class="field">
        <span class="muted">{t('tokenSelector.contractAddress')}</span>
        <input value={address} placeholder="0x..." onInput={(event) => setAddress(event.currentTarget.value)} />
      </label>
      <div class="error">{t('tokenSelector.importRisk')}</div>
      {error ? <div class="error">{error}</div> : null}
      <div class="dialog-actions">
        <button class="button primary" type="button" disabled={pending} onClick={importToken}>
          {pending ? t('tokenSelector.importing') : t('tokenSelector.importConfirm')}
        </button>
      </div>
    </BaseDialog>
  );
}
