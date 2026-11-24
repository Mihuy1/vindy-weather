import { usePlaces, useScreen, useServices } from "./AppContext.tsx";
import { FirstRun } from "./screens/FirstRun.tsx";
import { PlacePager } from "./screens/PlacePager.tsx";
import { Settings } from "./screens/Settings.tsx";
import "./styles.css";

export function App() {
  const { places } = usePlaces();
  const screen = useScreen();
  const { navigation } = useServices();

  if (places.length === 0) return <FirstRun />;
  if (screen.name === "settings") return <Settings onClose={() => navigation.back()} />;
  return <PlacePager onOpenSettings={() => navigation.push({ name: "settings" })} />;
}
