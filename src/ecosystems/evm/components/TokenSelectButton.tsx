import { t } from '../../../shared/i18n';
import type { Token } from '../domains/routefi/types';
import { TokenSelectButtonView } from '../../../shared/components/TokenSelectButtonView';
import { TokenAvatar } from './TokenAvatar';

interface TokenSelectButtonProps {
  token?: Token;
  label?: string;
  className?: string;
  disabled?: boolean;
  onClick: () => void;
}

export function TokenSelectButton(props: TokenSelectButtonProps) {
  return (
    <TokenSelectButtonView
      symbol={props.token?.symbol}
      label={props.label ?? t('Select')}
      avatar={props.token ? <TokenAvatar token={props.token} size="sm" /> : null}
      className={props.className}
      disabled={props.disabled}
      onClick={props.onClick}
    />
  );
}
