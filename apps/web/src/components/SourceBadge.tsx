import type { SourceId, Wrapper } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { SOURCE_COUNTRY, SOURCE_WRAPPER } from "../sources.ts";

export interface SourceBadgeProps {
  source: SourceId;
  withName?: boolean;
}

export interface OfficialBadgeProps {
  country: string;
  wrapper?: Wrapper | null;
}

export function OfficialBadge({ country, wrapper }: OfficialBadgeProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const values = { country: format.country(country), wrapper: wrapper?.name };
  return <span className="badge">{t(wrapper ? "source.officialBadgeVia" : "source.officialBadge", values)}</span>;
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
  if (!withName) {
    return <OfficialBadge country={country} wrapper={wrapper} />;
  }
  const values = { name, country: format.country(country), wrapper: wrapper?.name };
  return <span className="badge">{t(wrapper ? "source.officialVia" : "source.official", values)}</span>;
}
