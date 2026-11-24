import { createRoot } from "react-dom/client";
import { startApp } from "./root.tsx";

const app = await startApp({
  fetch: (input, init) => window.fetch(input, init),
  geolocation: navigator.geolocation,
  now: () => new Date(),
});

createRoot(document.getElementById("root")!).render(app);
