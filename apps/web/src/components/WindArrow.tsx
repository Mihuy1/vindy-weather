import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";

export interface WindArrowProps {
  degrees: number;
  size: number;
}

export function WindArrow({ degrees, size }: WindArrowProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  return (
    <svg
      className="wind-arrow"
      role="img"
      aria-label={t("wind.from", { direction: format.windDirection(degrees) })}
      width={size}
      height={size}
      viewBox="0 0 12 12"
      style={{ transform: `rotate(${degrees}deg)` }}
    >
      <path
        d="M6 1v10M6 11 3 8M6 11l3-3"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
