import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api.ts";
import { useServices } from "../AppContext.tsx";
import { LocationError } from "../currentLocation.ts";

export interface UseMyLocationProps {
  onOpened?: () => void;
}

type Problem = "denied" | "unavailable" | "noPlace" | "notAvailable" | "nominatimUnavailable" | "failed";

function problemOf(error: unknown): Problem {
  if (error instanceof LocationError) return error.problem;
  if (error instanceof ApiError && error.status === 422) return "noPlace";
  if (error instanceof ApiError && error.status === 404) return "notAvailable";
  if (error instanceof ApiError && error.status === 502 && !error.source) return "nominatimUnavailable";
  return "failed";
}

export function LocationArrow({ className }: { className?: string }) {
  return (
    <svg className={className} width="13" height="13" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M11 1L1 5.5l4.5 1.2L6.7 11z" fill="currentColor" />
    </svg>
  );
}

export function UseMyLocation({ onOpened }: UseMyLocationProps) {
  const { t } = useTranslation();
  const { currentLocation } = useServices();
  const [state, setState] = useState<{ busy: boolean; problem: Problem | null }>({ busy: false, problem: null });

  async function use() {
    setState({ busy: true, problem: null });
    try {
      await currentLocation.add();
      setState({ busy: false, problem: null });
      onOpened?.();
    } catch (error) {
      setState({ busy: false, problem: problemOf(error) });
    }
  }

  return (
    <div className="use-location">
      <button type="button" className="btn" onClick={() => void use()} disabled={state.busy}>
        <LocationArrow />
        {t("location.use")}
      </button>
      {state.busy && (
        <p className="sub" role="status">
          {t("location.finding")}
        </p>
      )}
      {state.problem && (
        <p className="err" role="alert">
          {t(`location.problems.${state.problem}`)}
        </p>
      )}
    </div>
  );
}
