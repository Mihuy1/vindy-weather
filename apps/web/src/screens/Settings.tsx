import { useId } from "react";
import { useTranslation } from "react-i18next";
import { usePlaces, useServices } from "../AppContext.tsx";
import { useReorderModifierLabel } from "../components/placeReorder.ts";
import { Segmented } from "../components/Segmented.tsx";
import { UseMyLocation } from "../components/UseMyLocation.tsx";
import type { Place, PlaceNavigation } from "../store/places.ts";
import { useLargerScreen } from "../viewport.ts";
import { PlacesList } from "./PlacesList.tsx";
import { PlaceSearch } from "./PlaceSearch.tsx";
import { UnitsSettings } from "./UnitsSettings.tsx";

const PLACE_NAVIGATION_OPTIONS: readonly PlaceNavigation[] = ["tabs", "sidebar"];

function PlaceNavigationSettings() {
  const { t } = useTranslation();
  const { places } = useServices();
  const { placeNavigation } = usePlaces();
  const name = useId();
  const modifier = useReorderModifierLabel();
  const selected = placeNavigation ?? "tabs";

  return (
    <section className="units place-nav-setting" aria-label={t("settings.placeNavigation")}>
      <ul className="list">
        <Segmented
          legend={t("settings.placeNavigation")}
          name={`${name}-place-navigation`}
          options={PLACE_NAVIGATION_OPTIONS}
          value={selected}
          label={(option) => t(`settings.placeNavigationOptions.${option}`)}
          onPick={(option) => places.setPlaceNavigation(option)}
        />
      </ul>
      <p className="foot">{t(`placeReorder.settingsHint.${selected}`, { key: modifier })}</p>
    </section>
  );
}

export interface SettingsProps {
  onClose: () => void;
  onSelectPlace?: (place: Place) => void;
  onOpenAttributions: () => void;
}

export function Settings({ onClose, onSelectPlace, onOpenAttributions }: SettingsProps) {
  const { t } = useTranslation();
  const largerScreen = useLargerScreen();
  return (
    <main className="screen settings-screen">
      <div className="top top-start">
        <button type="button" className="iconbtn" onClick={onClose} aria-label={t("settings.back")}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          </svg>
        </button>
        <h1>{t("settings.title")}</h1>
      </div>
      <div className="scroll">
        <PlaceSearch onPlaceOpened={onClose} />
        <UseMyLocation onOpened={onClose} />
        <section aria-labelledby="settings-places-heading">
          <h2 id="settings-places-heading" className="sect">
            {t("settings.places")}
          </h2>
          <PlacesList onSelectPlace={onSelectPlace} />
        </section>
        {largerScreen && <PlaceNavigationSettings />}
        <UnitsSettings />
        <section aria-labelledby="settings-about-heading">
          <h2 id="settings-about-heading" className="sect">
            {t("settings.about")}
          </h2>
          <ul className="list">
            <li>
              <button type="button" className="row" onClick={onOpenAttributions}>
                <span className="n">
                  <b>{t("settings.sourcesAndAttributions")}</b>
                </span>
                <span className="chev" aria-hidden="true">
                  ›
                </span>
              </button>
            </li>
            <li className="row">
              <span className="n">
                <b>{t("app.name")}</b>
                <span>{t("settings.aboutLicense")}</span>
              </span>
            </li>
          </ul>
        </section>
      </div>
    </main>
  );
}
