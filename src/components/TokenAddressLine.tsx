import { t } from '../i18n';
import { ZERO_ADDRESS } from '../config/chains';
import { compactAddress } from '../tokens/address-format';
import { CopyIconButton } from './CopyIconButton';

interface TokenAddressLineProps {
  address: string;
  nativeLabel?: string;
}

export function TokenAddressLine(props: TokenAddressLineProps) {
  if (props.address.toLowerCase() === ZERO_ADDRESS) {
    return <span class="token-address-line">{props.nativeLabel}</span>;
  }

  return (
    <span class="token-address-line">
      <span>{compactAddress(props.address)}</span>
      <CopyIconButton value={props.address} ariaLabel={t('tokenSelector.copyAddress')} />
    </span>
  );
}
