import { useLayoutEffect, useRef } from 'preact/hooks';
import { BaseDialog } from './BaseDialog';
import type { BaseDialogProps } from './BaseDialog';
import { attachMobileDialogDragExpand } from './mobile-dialog-drag-expand';

type MobileDragExpandableBaseDialogProps = Omit<BaseDialogProps, 'bodyRef' | 'mobileHeight'> & {
  mobileHeight: number;
  mobileDragExpandMaxHeight: number;
};

export function MobileDragExpandableBaseDialog(props: MobileDragExpandableBaseDialogProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const { mobileDragExpandMaxHeight, ...baseDialogProps } = props;

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (
      !props.open
      || !body
      || props.mobilePlacement === 'center'
      || mobileDragExpandMaxHeight <= 0
      || (window.visualViewport?.width ?? window.innerWidth) > 640
    ) return;
    const panel = body.parentElement;
    const frame = panel?.parentElement;
    const backdrop = frame?.parentElement;
    if (
      !(panel instanceof HTMLDivElement)
      || !(frame instanceof HTMLDivElement)
      || !(backdrop instanceof HTMLDivElement)
    ) return;
    return attachMobileDialogDragExpand({
      backdrop,
      body,
      frame,
      panel,
      initialHeight: props.mobileHeight,
      maxHeight: mobileDragExpandMaxHeight,
    });
  }, [mobileDragExpandMaxHeight, props.mobileHeight, props.mobilePlacement, props.open]);

  return <BaseDialog {...baseDialogProps} bodyRef={bodyRef} />;
}
