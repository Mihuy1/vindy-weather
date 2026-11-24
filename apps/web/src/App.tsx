import { usePlaces, useScreen, useServices } from "./AppContext.tsx";
import { Attributions } from "./screens/Attributions.tsx";
import { FirstRun } from "./screens/FirstRun.tsx";
import { PlacePager } from "./screens/PlacePager.tsx";
import { Settings } from "./screens/Settings.tsx";
import type { Place } from "./store/places.ts";
import "./styles.css";

export function App() {
  const { places } = usePlaces();
  const screen = useScreen();
  const { navigation } = useServices();

  function openSourcePicker(_place: Place) {
    navigation.push({ name: "settings" });
  }

  if (places.length === 0) return <FirstRun />;
  if (screen.name === "settings")
    return (
      <Settings onClose={() => navigation.back()} onOpenAttributions={() => navigation.push({ name: "attributions" })} />
    );
  if (screen.name === "attributions") return <Attributions onClose={() => navigation.back()} />;
  return (
    <PlacePager onOpenSettings={() => navigation.push({ name: "settings" })} onChangeSource={openSourcePicker} />
  );
}
