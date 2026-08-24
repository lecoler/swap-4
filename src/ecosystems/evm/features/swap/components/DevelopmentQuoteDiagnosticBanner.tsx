import { useState } from 'preact/hooks';
import {
  dismissUnifiedV7DevelopmentDiagnostic,
  isUnifiedV7DevelopmentDiagnosticDismissed,
} from '../../../domains/unified/versions/single-plan-v7/development-diagnostic';

export interface DevelopmentQuoteDiagnosticBannerProps {
  message: string;
}

export function DevelopmentQuoteDiagnosticBanner(props: DevelopmentQuoteDiagnosticBannerProps) {
  const [dismissedMessage, setDismissedMessage] = useState<string>();
  const dismissed = dismissedMessage === props.message
    || isUnifiedV7DevelopmentDiagnosticDismissed(props.message);
  if (dismissed) return null;
  return (
    <div
      class="error swap-submit-error"
      role="alert"
      style={{ position: 'relative', paddingRight: '42px' }}
    >
      {props.message}
      <button
        class="icon-button dialog-close-button"
        type="button"
        aria-label="关闭开发报价诊断"
        onClick={() => {
          setDismissedMessage(props.message);
          dismissUnifiedV7DevelopmentDiagnostic(props.message);
        }}
        style={{
          position: 'absolute',
          right: '6px',
          top: '6px',
          width: '28px',
          height: '28px',
          borderColor: 'currentColor',
          background: 'transparent',
          color: 'inherit',
        }}
      >
        <span class="close-icon" aria-hidden="true" />
      </button>
    </div>
  );
}
