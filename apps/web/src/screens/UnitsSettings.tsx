import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, usePlaces, useServices } from "../AppContext.tsx";
import { Segmented } from "../components/Segmented.tsx";
import type { UnitSystem, WindSpeedUnit } from "../format.ts";

const UNIT_SYSTEMS: readonly UnitSystem[] = ["metric", "imperial"];
const WIND_SPEED_UNITS: readonly WindSpeedUnit[] = ["m/s", "km/h", "mph"];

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
