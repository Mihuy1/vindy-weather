import partlyCloudyDay from "@meteocons/svg-static/fill/partly-cloudy-day.svg?no-inline";
import { useTranslation } from "react-i18next";
import { UseMyLocation } from "../components/UseMyLocation.tsx";
import { PlaceSearch } from "./PlaceSearch.tsx";

export function FirstRun() {
  const { t } = useTranslation();
  return (
    <main className="screen empty">
      <img className="empty-icon" src={partlyCloudyDay} alt="" width={64} height={64} draggable={false} />
      <h1>{t("app.name")}</h1>
      <p className="sub">{t("app.tagline")}</p>
      <PlaceSearch />
      <UseMyLocation />
    </main>
  );
}
