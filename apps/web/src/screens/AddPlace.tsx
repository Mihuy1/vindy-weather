import { useTranslation } from "react-i18next";
import { UseMyLocation } from "../components/UseMyLocation.tsx";
import { PlaceSearch } from "./PlaceSearch.tsx";

export interface AddPlaceProps {
  onClose: () => void;
}

export function AddPlace({ onClose }: AddPlaceProps) {
  const { t } = useTranslation();
  return (
    <main className="screen add-place-screen">
      <div className="top top-start">
        <button type="button" className="iconbtn" onClick={onClose} aria-label={t("settings.back")}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          </svg>
        </button>
        <h1>{t("placeTabs.addPlace")}</h1>
      </div>
      <div className="scroll">
        <PlaceSearch onPlaceOpened={onClose} autoFocus />
        <UseMyLocation onOpened={onClose} />
      </div>
    </main>
  );
}
