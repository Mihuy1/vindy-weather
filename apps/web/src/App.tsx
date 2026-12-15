import type { Warning } from "@vindy/core";
import type { ReactNode } from "react";
import { usePlaces, useScreen, useServices } from "./AppContext.tsx";
import { RadarFullscreen } from "./components/RadarFullscreen.tsx";
import { WarningSheet } from "./components/WarningSheet.tsx";
import type { Screen } from "./navigation.ts";
import { AddPlace } from "./screens/AddPlace.tsx";
import { Attributions } from "./screens/Attributions.tsx";
import { FirstRun } from "./screens/FirstRun.tsx";
import { LanguageSettings } from "./screens/LanguageSettings.tsx";
import { LargerScreenShell } from "./screens/LargerScreenShell.tsx";
import { PlacePager } from "./screens/PlacePager.tsx";
import { Settings } from "./screens/Settings.tsx";
import { SourcePicker } from "./screens/SourcePicker.tsx";
import type { Place } from "./store/places.ts";
import { useLargerScreen } from "./viewport.ts";
import "./styles.css";

export function App() {
  const { places } = usePlaces();
  const screen = useScreen();
  const largerScreen = useLargerScreen();
  const { navigation, places: placesStore } = useServices();

  function openSourcePicker(place: Place) {
    navigation.push({ name: "source-picker", placeId: place.id });
  }

  function openWarning(place: Place, warning: Warning) {
    navigation.push({ name: "warning", placeId: place.id, warningId: warning.id });
  }

  function openRadar(place: Place) {
    navigation.push({ name: "radar", placeId: place.id });
  }

  function onPlaceRemoved() {
    if (placesStore.getSnapshot().places.length === 0) {
      navigation.closeAll();
      return;
    }
    navigation.back();
  }

  function screenContent(current: Screen): ReactNode {
    if (current.name === "source-picker") {
      const place = places.find((entry) => entry.id === current.placeId);
      if (!place) return null;
      return (
        <SourcePicker
          place={place}
          onClose={() => navigation.back()}
          onSourceChanged={() => navigation.closeAll()}
          onRemoved={onPlaceRemoved}
        />
      );
    }
    if (current.name === "language") return <LanguageSettings onClose={() => navigation.back()} />;
    if (current.name === "attributions") return <Attributions onClose={() => navigation.back()} />;
    if (current.name === "add-place") return <AddPlace onClose={() => navigation.back()} />;
    if (current.name === "settings") {
      return (
        <Settings
          onClose={() => navigation.back()}
          onSelectPlace={openSourcePicker}
          onOpenLanguage={() => navigation.push({ name: "language" })}
          onOpenAttributions={() => navigation.push({ name: "attributions" })}
        />
      );
    }
    return null;
  }

  if (places.length === 0) return <FirstRun />;

  const content = screenContent(screen);
  const warningPlace = screen.name === "warning" ? places.find((entry) => entry.id === screen.placeId) : undefined;
  const warningSheet = screen.name === "warning" && warningPlace && (
    <WarningSheet
      key={`${warningPlace.id}:${screen.warningId}`}
      place={warningPlace}
      warningId={screen.warningId}
      onClose={() => navigation.back()}
    />
  );

  const radarPlace = screen.name === "radar" ? places.find((entry) => entry.id === screen.placeId) : undefined;
  const radarOverlay = radarPlace && (
    <RadarFullscreen key={radarPlace.id} place={radarPlace} onClose={() => navigation.back()} />
  );
  const overlay = warningSheet || radarOverlay;

  if (largerScreen) {
    return (
      <LargerScreenShell
        content={content}
        onChangeSource={openSourcePicker}
        onOpenWarning={openWarning}
        onOpenRadar={openRadar}
        overlay={overlay}
      />
    );
  }

  if (content) return content;
  return (
    <>
      <PlacePager
        onOpenSettings={() => navigation.push({ name: "settings" })}
        onChangeSource={openSourcePicker}
        onOpenWarning={openWarning}
        onOpenRadar={openRadar}
      />
      {overlay}
    </>
  );
}
