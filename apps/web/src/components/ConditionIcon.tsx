import type { Condition } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { conditionIconPair } from "../conditions.ts";

export interface ConditionIconProps {
  condition: Condition;
  isDaylight: boolean | undefined;
  size: number;
  className?: string;
  decorative?: boolean;
}

export function ConditionIcon({ condition, isDaylight, size, className, decorative }: ConditionIconProps) {
  const { t } = useTranslation();
  const { light, dark } = conditionIconPair(condition, isDaylight);
  return (
    <picture className={className ? `condition-icon ${className}` : "condition-icon"}>
      <source media="(prefers-color-scheme: dark)" srcSet={dark} />
      <img
        src={light}
        alt={decorative ? "" : t(`conditions.${condition}`)}
        width={size}
        height={size}
        draggable={false}
      />
    </picture>
  );
}
