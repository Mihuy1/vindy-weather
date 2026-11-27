import { useId } from "react";

export interface SegmentedProps<T extends string> {
  legend: string;
  summary?: string;
  name: string;
  options: readonly T[];
  value: T;
  label: (option: T) => string;
  onPick: (option: T) => void;
}

export function Segmented<T extends string>({
  legend,
  summary,
  name,
  options,
  value,
  label,
  onPick,
}: SegmentedProps<T>) {
  const summaryId = useId();
  return (
    <li className="srow">
      <fieldset className="srow-field" aria-describedby={summary ? summaryId : undefined}>
        <legend className="srow-label">
          {legend}
          {summary && <span id={summaryId}>{summary}</span>}
        </legend>
        <div className="seg">
          {options.map((option) => (
            <label key={option} className="seg-option">
              <input
                type="radio"
                name={name}
                value={option}
                checked={option === value}
                onChange={() => onPick(option)}
                onClick={() => onPick(option)}
              />
              <span>{label(option)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </li>
  );
}
