import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';

interface TooltipProps {
  label: string;
  content: ComponentChildren;
  children: ComponentChildren;
  className?: string;
  popoverClassName?: string;
}

let tooltipIdSeed = 0;

export function Tooltip(props: TooltipProps) {
  const [open, setOpen] = useState(false);
  const tooltipIdRef = useRef('');
  const ignoreNextFocusRef = useRef(false);
  if (!tooltipIdRef.current) tooltipIdRef.current = `tooltip-${++tooltipIdSeed}`;

  const showFromTouch = (pointerType: string) => {
    // 移动端按住时临时展示，松开后隐藏，避免轻弹层常驻遮挡内容。
    if (pointerType === 'touch' || pointerType === 'pen') {
      ignoreNextFocusRef.current = true;
      setOpen(true);
    }
  };

  const hideFromTouch = (pointerType: string) => {
    if (pointerType === 'touch' || pointerType === 'pen') setOpen(false);
  };

  return (
    <span class="tooltip-root">
      <button
        class={`tooltip-trigger ${props.className ?? ''}`}
        type="button"
        aria-label={props.label}
        aria-describedby={open ? tooltipIdRef.current : undefined}
        aria-expanded={open}
        onBlur={() => setOpen(false)}
        onFocus={() => {
          if (ignoreNextFocusRef.current) {
            ignoreNextFocusRef.current = false;
            return;
          }
          setOpen(true);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onPointerCancel={(event) => hideFromTouch(event.pointerType)}
        onPointerDown={(event) => showFromTouch(event.pointerType)}
        onPointerLeave={(event) => hideFromTouch(event.pointerType)}
        onPointerUp={(event) => hideFromTouch(event.pointerType)}
      >
        {props.children}
      </button>
      {open ? (
        <span class={`tooltip-popover ${props.popoverClassName ?? ''}`} id={tooltipIdRef.current} role="tooltip">
          {props.content}
        </span>
      ) : null}
    </span>
  );
}
