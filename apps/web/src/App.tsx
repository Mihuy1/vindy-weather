import type { Warning } from "@vindy/core";
import { usePlaces, useScreen, useServices } from "./AppContext.tsx";
import { WarningSheet } from "./components/WarningSheet.tsx";
import { Attributions } from "./screens/Attributions.tsx";
import { FirstRun } from "./screens/FirstRun.tsx";
import { PlacePager } from "./screens/PlacePager.tsx";
import { Settings } from "./screens/Settings.tsx";
import { SourcePicker } from "./screens/SourcePicker.tsx";
import type { Place } from "./store/places.ts";
import "./styles.css";

export function App() {
  const { places } = usePlaces();
  const screen = useScreen();
  const { navigation, places: placesStore } = useServices();

  function openSourcePicker(place: Place) {
    navigation.push({ name: "source-picker", placeId: place.id });
  }

  function openWarning(place: Place, warning: Warning) {
    navigation.push({ name: "warning", placeId: place.id, warningId: warning.id });
  }

  function onPlaceRemoved() {
    if (placesStore.getSnapshot().places.length === 0) {
      navigation.closeAll();
      return;
    }
    navigation.back();
  }

  if (places.length === 0) return <FirstRun />;
  if (screen.name === "source-picker") {
    const place = places.find((entry) => entry.id === screen.placeId);
    if (place) {
      return (
        <SourcePicker
          place={place}
          onClose={() => navigation.back()}
          onSourceChanged={() => navigation.closeAll()}
          onRemoved={onPlaceRemoved}
        />
      );
    }
  }
  if (screen.name === "attributions") return <Attributions onClose={() => navigation.back()} />;
  if (screen.name === "settings") {
    return (
      <Settings
        onClose={() => navigation.back()}
        onSelectPlace={openSourcePicker}
        onOpenAttributions={() => navigation.push({ name: "attributions" })}
      />
    );
  }
  const warningPlace = screen.name === "warning" ? places.find((entry) => entry.id === screen.placeId) : undefined;
  return (
    <>
      <PlacePager
        onOpenSettings={() => navigation.push({ name: "settings" })}
        onChangeSource={openSourcePicker}
        onOpenWarning={openWarning}
      />
      {screen.name === "warning" && warningPlace && (
        <WarningSheet
          key={`${warningPlace.id}:${screen.warningId}`}
          place={warningPlace}
          warningId={screen.warningId}
          onClose={() => navigation.back()}
        />
      )}
    </>
  );
}
