import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

interface SelectControlOption<T extends string> {
  value: T;
  label: string;
  shortLabel?: string;
}

interface SelectControlProps<T extends string> {
  value: T;
  options: SelectControlOption<T>[];
  ariaLabel: string;
  onChange: (value: T) => void;
}

export function SelectControl<T extends string>(props: SelectControlProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = useMemo(
    () => props.options.find((option) => option.value === props.value) ?? props.options[0],
    [props.options, props.value],
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const selectOption = (value: T) => {
    props.onChange(value);
    setOpen(false);
  };

  return (
    <div class={`select-control${open ? ' open' : ''}`} ref={rootRef}>
      <button
        class="select-control-trigger"
        type="button"
        aria-label={props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span class="select-control-label-full">{selected?.label ?? props.value}</span>
        <span class="select-control-label-short">{selected?.shortLabel ?? selected?.label ?? props.value}</span>
        <span class="chevron-icon" aria-hidden="true" />
      </button>
      {open ? (
        <div class="select-control-menu" role="listbox" aria-label={props.ariaLabel}>
          {props.options.map((option) => (
            <button
              class={`select-control-option${option.value === props.value ? ' selected' : ''}`}
              type="button"
              role="option"
              aria-selected={option.value === props.value}
              key={option.value}
              onClick={() => selectOption(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
