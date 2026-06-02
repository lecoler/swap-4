interface SelectControlOption<T extends string> {
  value: T;
  label: string;
}

interface SelectControlProps<T extends string> {
  value: T;
  options: SelectControlOption<T>[];
  ariaLabel: string;
  onChange: (value: T) => void;
}

export function SelectControl<T extends string>(props: SelectControlProps<T>) {
  return (
    <label class="select-control">
      <span class="visually-hidden">{props.ariaLabel}</span>
      <select
        class="select-control-input"
        aria-label={props.ariaLabel}
        value={props.value}
        onChange={(event) => props.onChange(event.currentTarget.value as T)}
      >
        {props.options.map((option) => (
          <option value={option.value} key={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span class="chevron-icon" aria-hidden="true" />
    </label>
  );
}
