import { useTranslation } from "react-i18next";
import { PlaceSearch } from "./PlaceSearch.tsx";

export interface SettingsProps {
  onClose: () => void;
}

export function Settings({ onClose }: SettingsProps) {
  const { t } = useTranslation();
  return (
    <main className="screen">
      <div className="top">
        <button type="button" className="iconbtn" onClick={onClose} aria-label={t("settings.back")}>
          ‹
        </button>
        <h1>{t("settings.title")}</h1>
      </div>
      <div className="scroll">
        <h2 className="sect">{t("settings.addPlace")}</h2>
        <PlaceSearch onPlaceOpened={onClose} />
      </div>
    </main>
  );
}
