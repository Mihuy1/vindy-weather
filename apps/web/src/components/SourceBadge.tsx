import type { SourceId } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { SOURCE_COUNTRY, SOURCE_WRAPPER } from "../sources.ts";

export interface SourceBadgeProps {
  source: SourceId;
  withName?: boolean;
}

export function SourceBadge({ source, withName = false }: SourceBadgeProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const name = t(`source.names.${source}`);
  const country = SOURCE_COUNTRY[source];
  if (!country) {
    return <span className="badge agg">{withName ? t("source.aggregator", { name }) : t("source.aggregatorBadge")}</span>;
  }
  const wrapper = SOURCE_WRAPPER[source];
  const values = { name, country: format.country(country), wrapper: wrapper?.name };
  const key = withName
    ? wrapper
      ? "source.officialVia"
      : "source.official"
    : wrapper
      ? "source.officialBadgeVia"
      : "source.officialBadge";
  return <span className="badge">{t(key, values)}</span>;
}
