import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, usePlaces, useServices } from "../AppContext.tsx";
import type { UnitSystem, WindSpeedUnit } from "../format.ts";

const UNIT_SYSTEMS: readonly UnitSystem[] = ["metric", "imperial"];
const WIND_SPEED_UNITS: readonly WindSpeedUnit[] = ["m/s", "km/h", "mph"];

interface SegmentedProps<T extends string> {
  legend: string;
  summary?: string;
  name: string;
  options: readonly T[];
  value: T;
  label: (option: T) => string;
  onPick: (option: T) => void;
}

function Segmented<T extends string>({ legend, summary, name, options, value, label, onPick }: SegmentedProps<T>) {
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

export function UnitsSettings() {
  const { t } = useTranslation();
  const { places } = useServices();
  const { windSpeedUnit: pickedWindSpeedUnit } = usePlaces();
  const format = useFormatter();
  const name = useId();

  return (
    <section className="units" aria-labelledby={`${name}-heading`}>
      <h2 id={`${name}-heading`} className="sect">
        {t("settings.units")}
      </h2>
      <ul className="list">
        <Segmented
          legend={t("units.unitSystem")}
          summary={format.unitSystem === "imperial" ? t("units.imperialSummary") : t("units.metricSummary")}
          name={`${name}-system`}
          options={UNIT_SYSTEMS}
          value={format.unitSystem}
          label={(option) => t(`units.${option}`)}
          onPick={(option) => places.setUnitSystem(option)}
        />
        <Segmented
          legend={t("units.windSpeed")}
          summary={pickedWindSpeedUnit === null ? t("units.windFollows") : undefined}
          name={`${name}-wind`}
          options={WIND_SPEED_UNITS}
          value={format.windSpeedUnit}
          label={(option) => t(`units.windSpeedUnits.${option}`)}
          onPick={(option) => places.setWindSpeedUnit(option)}
        />
      </ul>
    </section>
  );
}
