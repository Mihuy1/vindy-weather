import type { Condition } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { conditionIconUrl } from "../conditions.ts";

export interface ConditionIconProps {
  condition: Condition;
  isDaylight: boolean | undefined;
  size: number;
  className?: string;
}

export function ConditionIcon({ condition, isDaylight, size, className }: ConditionIconProps) {
  const { t } = useTranslation();
  return (
    <img
      className={className ? `condition-icon ${className}` : "condition-icon"}
      src={conditionIconUrl(condition, isDaylight)}
      alt={t(`conditions.${condition}`)}
      width={size}
      height={size}
      draggable={false}
    />
  );
}
