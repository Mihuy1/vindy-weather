import { createRoot } from "react-dom/client";
import { startApp } from "./root.tsx";

function reloadWhenANewBuildTakesOver(serviceWorker: ServiceWorkerContainer) {
  const isUpdate = Boolean(serviceWorker.controller);
  let reloading = false;
  serviceWorker.addEventListener("controllerchange", () => {
    if (!isUpdate || reloading) return;
    reloading = true;
    window.location.reload();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    serviceWorker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => undefined);
  });
}

if ("serviceWorker" in navigator) reloadWhenANewBuildTakesOver(navigator.serviceWorker);

const app = await startApp({
  fetch: (input, init) => window.fetch(input, init),
  geolocation: navigator.geolocation,
  now: () => new Date(),
});

createRoot(document.getElementById("root")!).render(app);
