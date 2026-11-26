# The daily condition switches to precipitation from 0.5 mm

The most common daytime condition ([0005](0005-condition-taxonomy-and-daily-aggregation.md)) can hide a day's rain: a day in Espoo with 0.6 mm of afternoon and evening showers came out cloudy. So when a day's precipitation total, rounded to 0.1 mm, is 0.5 mm or more, its daily condition becomes the most common precipitation condition (drizzle through thundershowers) across **all** of the day's hours, with ties going to the more severe one. The condition keeps the source's own type and intensity, such as light rain showers or light snow. This amends [0005](0005-condition-taxonomy-and-daily-aggregation.md) and [0008](0008-forecast-intervals-and-calculated-daily-values.md).

- Below 0.5 mm the usual rule stands. The switch only ever adds precipitation, so a drizzle day under 0.5 mm keeps drizzle.
- If no hour of the day has a precipitation condition (a long interval with an amount but a cloudy symbol), the usual condition stays. Inventing a rain condition the source never gave would be estimating ([0004](0004-source-policy.md)).
- The same 0.5 mm is where the daily amount stops being muted in the app, so a precipitation icon never sits next to a muted amount.

0.5 mm follows MET Norway's own symbol code (`metno/weather_symbol`), where a 6-hour block under 0.5 mm keeps a dry symbol. It's roughly where pavement gets wet all over, and about half a centimetre of snow.

## Considered Options

- **0.1–0.3 mm:** about half of Nordic days reach 0.1 mm, and models forecast many small drizzle amounts on days that stay dry, so icons would cry rain far too often. FMI's reported "under 0.3 mm is a dry day" wording couldn't be verified.
- **1.0 mm (the WMO wet day):** hides steady drizzle days and 1–2 cm of fresh cold snow, and keeps the Espoo day cloudy.
- **1.0 mm plus a precipitation chance over 25–30%** (Breezy Weather, Pirate Weather): not every source gives a chance, and it would also keep the Espoo day cloudy.
- **Most severe condition of the day:** already rejected in 0005; one brief shower makes the whole day look rainy.

## Consequences

- Today is the whole local day, as for every other day ([0008](0008-forecast-intervals-and-calculated-daily-values.md)). When the source gives today's past hours (FMI does), a morning shower that has already passed still counts towards today's total and can switch today's icon. When it doesn't, today is a partial day and the rule applies to the hours that are there.
- The threshold is in millimetres; imperial users see it converted (about 0.02 in).
