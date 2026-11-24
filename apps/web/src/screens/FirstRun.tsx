import { useTranslation } from "react-i18next";
import { UseMyLocation } from "../components/UseMyLocation.tsx";
import { PlaceSearch } from "./PlaceSearch.tsx";

export function FirstRun() {
  const { t } = useTranslation();
  return (
    <main className="screen empty">
      <h1>{t("app.name")}</h1>
      <p className="sub">{t("app.tagline")}</p>
      <PlaceSearch />
      <UseMyLocation />
    </main>
  );
}
