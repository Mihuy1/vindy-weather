import type { Warning } from "@vindy/core";
import type { ReactNode } from "react";
import { usePlaces, useScreen, useServices } from "../AppContext.tsx";
import type { Screen } from "../navigation.ts";
import type { Place } from "../store/places.ts";
import { PlacePage } from "./PlacePage.tsx";
import { PlaceSidebar } from "./PlaceSidebar.tsx";
import { PLACE_PANEL_ID, placeTabId, PlaceTabs, type PlaceNavigationProps } from "./PlaceTabs.tsx";

export interface LargerScreenShellProps {
  content: ReactNode;
  overlay: ReactNode;
  onChangeSource: (place: Place) => void;
  onOpenWarning: (place: Place, warning: Warning) => void;
  onOpenRadar: (place: Place) => void;
}

function activeView(screen: Screen, content: ReactNode): PlaceNavigationProps["activeView"] {
  if (!content) return "place";
  if (screen.name === "settings" || screen.name === "add-place") return screen.name;
  return "other";
}

export function LargerScreenShell({ content, overlay, onChangeSource, onOpenWarning, onOpenRadar }: LargerScreenShellProps) {
  const { places, lastViewedPlaceId, placeNavigation } = usePlaces();
  const screen = useScreen();
  const { navigation, places: placesStore } = useServices();
  const activePlace = places.find((place) => place.id === lastViewedPlaceId) ?? places[0];
  const view = activeView(screen, content);
  const useSidebar = placeNavigation === "sidebar";

  function selectPlace(place: Place) {
    if (view !== "place") navigation.closeAll();
    placesStore.openPlace(place.id);
  }

  function openScreen(name: "settings" | "add-place") {
    if (screen.name === name) return;
    if (view === "place") navigation.push({ name });
    else navigation.replace({ name });
  }

  const navProps: PlaceNavigationProps = {
    activeView: view,
    onSelectPlace: selectPlace,
    onAddPlace: () => openScreen("add-place"),
    onOpenSettings: () => openScreen("settings"),
  };

  const placeView = activePlace && (
    <main className="screen wide-place">
      <div
        className="wide-panel"
        role={useSidebar ? undefined : "tabpanel"}
        id={useSidebar ? undefined : PLACE_PANEL_ID}
        aria-labelledby={useSidebar ? undefined : placeTabId(activePlace.id)}
      >
        <PlacePage
          key={activePlace.id}
          place={activePlace}
          onChangeSource={() => onChangeSource(activePlace)}
          onOpenWarning={(warning) => onOpenWarning(activePlace, warning)}
          onOpenRadar={() => onOpenRadar(activePlace)}
        />
      </div>
    </main>
  );

  return (
    <div className={useSidebar ? "wide-shell wide-shell-sidebar" : "wide-shell"}>
      {useSidebar ? <PlaceSidebar {...navProps} /> : <PlaceTabs {...navProps} />}
      <div className="wide-main">{content ?? placeView}</div>
      {overlay}
    </div>
  );
}
