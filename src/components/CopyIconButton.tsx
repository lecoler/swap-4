import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { CopyIcon } from './CopyIcon';

interface CopyIconButtonProps {
  value: string;
  ariaLabel: string;
  copiedLabel?: string;
}

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // 部分钱包内置浏览器会暴露 clipboard 但拒绝写入，继续走 textarea 降级复制。
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    if (typeof document.execCommand !== 'function') return false;
    return document.execCommand('copy');
  } finally {
    textarea.remove();
  }
}

export function CopyIconButton(props: CopyIconButtonProps) {
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<number>();

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const copy = async (event: MouseEvent) => {
    // 复制按钮经常放在可点击列表行内，必须阻止冒泡，避免用户复制地址时误选中代币。
    event.preventDefault();
    event.stopPropagation();
    if (await copyText(props.value)) {
      setCopied(true);
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = window.setTimeout(() => setCopied(false), 900);
    } else {
      setCopied(false);
    }
  };

  return (
    <span class="copy-icon-root">
      <button
        class={`copy-icon-button${copied ? ' copied' : ''}`}
        type="button"
        aria-label={props.ariaLabel}
        data-copied={copied ? 'true' : 'false'}
        onClick={copy}
      >
        <CopyIcon />
      </button>
      {copied ? (
        <span class="copy-feedback-popover" role="status" aria-live="polite">
          {props.copiedLabel ?? t('common.copied')}
        </span>
      ) : null}
    </span>
  );
}
