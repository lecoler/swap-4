import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../shared/i18n';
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
  const buttonRef = useRef<HTMLButtonElement>(null);
  const feedbackRef = useRef<HTMLSpanElement | null>(null);
  const resetTimerRef = useRef<number>();

  const updatePopoverPosition = () => {
    const button = buttonRef.current;
    const feedback = feedbackRef.current;
    if (!button || !feedback || typeof window === 'undefined') return;
    const rect = button.getBoundingClientRect();
    const horizontalGap = 36;
    const left = Math.min(Math.max(horizontalGap, rect.left + rect.width / 2), Math.max(horizontalGap, window.innerWidth - horizontalGap));
    const top = Math.max(8, rect.top - 8);
    feedback.style.left = `${left}px`;
    feedback.style.top = `${top}px`;
  };

  const removeFeedback = () => {
    feedbackRef.current?.remove();
    feedbackRef.current = null;
  };

  const showFeedback = () => {
    if (typeof document === 'undefined') return;
    let feedback = feedbackRef.current;
    if (!feedback) {
      // 提示节点挂到 body，避免地址行、历史行等 overflow 容器裁掉“已复制”。
      feedback = document.createElement('span');
      feedback.className = 'copy-feedback-popover';
      feedback.setAttribute('role', 'status');
      feedback.setAttribute('aria-live', 'polite');
      document.body.appendChild(feedback);
      feedbackRef.current = feedback;
    }
    feedback.textContent = props.copiedLabel ?? t('common.copied');
    updatePopoverPosition();
  };

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
      removeFeedback();
    };
  }, []);

  useEffect(() => {
    if (!copied || typeof window === 'undefined') return;
    updatePopoverPosition();
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);
    return () => {
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
    };
  }, [copied]);

  const copy = async (event: MouseEvent) => {
    // 复制按钮经常放在可点击列表行内，必须阻止冒泡，避免用户复制地址时误选中代币。
    event.preventDefault();
    event.stopPropagation();
    if (await copyText(props.value)) {
      showFeedback();
      setCopied(true);
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        removeFeedback();
      }, 900);
    } else {
      setCopied(false);
      removeFeedback();
    }
  };

  return (
    <span class="copy-icon-root">
      <button
        ref={buttonRef}
        class={`copy-icon-button${copied ? ' copied' : ''}`}
        type="button"
        aria-label={props.ariaLabel}
        data-copied={copied ? 'true' : 'false'}
        onClick={copy}
      >
        <CopyIcon />
      </button>
    </span>
  );
}
