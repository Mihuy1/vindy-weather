import { useEffect, useState } from "react";
import { api } from "./api.ts";

export function App() {
  const [status, setStatus] = useState("checking…");

  useEffect(() => {
    api.api.health
      .$get()
      .then((res) => res.json())
      .then((body) => setStatus(body.ok ? "backend ok" : "backend not ok"))
      .catch(() => setStatus("backend unreachable"));
  }, []);

  return (
    <main>
      <h1>Vindy Weather</h1>
      <p>{status}</p>
    </main>
  );
}
