import type { Condition } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { conditionIconTransform, conditionIconUrl } from "../conditions.ts";

export interface ConditionIconProps {
  condition: Condition;
  isDaylight: boolean | undefined;
  size: number;
  className?: string;
}

export function ConditionIcon({ condition, isDaylight, size, className }: ConditionIconProps) {
  const { t } = useTranslation();
  const url = conditionIconUrl(condition, isDaylight);
  const transform = conditionIconTransform(url);
  return (
    <img
      className={className ? `condition-icon ${className}` : "condition-icon"}
      src={url}
      alt={t(`conditions.${condition}`)}
      width={size}
      height={size}
      draggable={false}
      style={transform ? { transform } : undefined}
    />
  );
}
