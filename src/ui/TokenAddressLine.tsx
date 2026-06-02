import { t } from '../i18n';
import { compactAddress } from '../tokens/address-format';
import { CopyIconButton } from './CopyIconButton';

interface TokenAddressLineProps {
  address: string;
}

export function TokenAddressLine(props: TokenAddressLineProps) {
  return (
    <span class="token-address-line">
      <span>{compactAddress(props.address)}</span>
      <CopyIconButton value={props.address} ariaLabel={t('tokenSelector.copyAddress')} />
    </span>
  );
}
