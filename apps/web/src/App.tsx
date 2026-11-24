import { useState } from "react";
import { usePlaces } from "./AppContext.tsx";
import { FirstRun } from "./screens/FirstRun.tsx";
import { PlacePage } from "./screens/PlacePage.tsx";
import { Settings } from "./screens/Settings.tsx";
import "./styles.css";

export function App() {
  const { places, lastViewedPlaceId } = usePlaces();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const place = places.find((p) => p.id === lastViewedPlaceId) ?? places[0];

  if (!place) return <FirstRun />;
  if (settingsOpen) return <Settings onClose={() => setSettingsOpen(false)} />;
  return <PlacePage key={place.id} place={place} onOpenSettings={() => setSettingsOpen(true)} />;
}
