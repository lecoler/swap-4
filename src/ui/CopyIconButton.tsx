import { useState } from 'preact/hooks';

interface CopyIconButtonProps {
  value: string;
  ariaLabel: string;
}

export function CopyIconButton(props: CopyIconButtonProps) {
  const [copied, setCopied] = useState(false);

  const copy = async (event: MouseEvent) => {
    // 复制按钮经常放在可点击列表行内，必须阻止冒泡，避免用户复制地址时误选中代币。
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard?.writeText(props.value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 900);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button class="copy-icon-button" type="button" aria-label={props.ariaLabel} onClick={copy}>
      {copied ? '✓' : '⧉'}
    </button>
  );
}
