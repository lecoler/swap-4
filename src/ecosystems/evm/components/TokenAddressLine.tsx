import { t } from '../../../shared/i18n';
import { ZERO_ADDRESS } from '../config/chains';
import { compactAddress } from '../domains/tokens/address-format';
import { TokenAddressLineView } from '../../../shared/components/TokenAddressLineView';

interface TokenAddressLineProps {
  address: string;
  nativeLabel?: string;
}

export function TokenAddressLine(props: TokenAddressLineProps) {
  return (
    <TokenAddressLineView
      address={props.address}
      compactAddress={compactAddress(props.address)}
      nativeLabel={props.nativeLabel}
      isNative={props.address.toLowerCase() === ZERO_ADDRESS}
      copyLabel={t('Copy contract address')}
    />
  );
}
