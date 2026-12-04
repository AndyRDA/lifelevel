import { useRef, type ReactNode } from "react";

export function ErrorAlert({ message, label }: { message: string | null; label?: string }) {
  if (!message) {
    return null;
  }
  return (
    <div className="ll-alert ll-alert--ember" role="alert">
      {label && <strong>{label} </strong>}
      {message}
    </div>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  title: string;
  sub: ReactNode;
}

interface SegmentedRadioProps<T extends string> {
  name: string;
  legend: string;
  hideLegend?: boolean;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

export function SegmentedRadio<T extends string>({
  name,
  legend,
  hideLegend = false,
  options,
  value,
  onChange,
}: SegmentedRadioProps<T>) {
  return (
    <fieldset className="ll-field ll-fieldset">
      <legend className={hideLegend ? "ll-sr-only" : "ll-label"}>{legend}</legend>
      <div className={`ll-seg-grid ll-seg-grid--${options.length}`}>
        {options.map((option) => (
          <label
            key={option.value}
            className={`ll-seg-btn${option.value === value ? " is-selected" : ""}`}
          >
            <input
              type="radio"
              className="ll-sr-only"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span className="ll-seg-title">{option.title}</span>
            <span className="ll-seg-sub">{option.sub}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface JsonFilePickerProps {
  className: string;
  disabled?: boolean;
  onPick: (file: File) => void;
  children: ReactNode;
}

export function JsonFilePicker({ className, disabled, onPick, children }: JsonFilePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="ll-sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onPick(file);
        }}
      />
      <button
        type="button"
        className={className}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        {children}
      </button>
    </>
  );
}
