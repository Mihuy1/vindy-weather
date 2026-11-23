# Forecast intervals, and daily values always calculated from them

Sources don't give hourly values all the way out: MET Norway switches to 6-hour intervals after about 2.5 days, and SMHI goes from 1 to 3, 6 and 12 hours. So an adapter returns **forecast intervals** of 1, 3, 6 or 12 hours, each starting at a UTC time, with amounts (precipitation) totalled over the interval. The hourly forecast is built from the one-hour intervals only. This amends [0005](0005-condition-taxonomy-and-daily-aggregation.md) and [0006](0006-timezone-independent-caching-and-etiquette.md).

Every source's daily forecast is calculated by `dailyFromHourly` from its intervals, never taken from the source's own daily output. This reverses the architecture's earlier "a source's own daily values come first". Two reasons:
- Sources disagree on what a day's weather is. Open-Meteo takes the most severe, MET gives 12-hour symbols, NWS gives 12-hour day and night blocks, and FMI's website shows 15:00. One rule makes every source's daily forecast mean the same thing.
- A source's own days are calculated in some time zone (Open-Meteo needs a `timezone` parameter) or don't line up with local midnight. Using them would mean caching each forecast once per time zone.

The rules for intervals longer than an hour:
- **Daily condition:** an interval counts once for each of its hours inside 06:00–18:00 local time.
- **Precipitation:** an interval's total goes to the day its interval starts in. Splitting it across midnight would be estimating.
- **Minimum and maximum temperature:** taken from the intervals' values only, the same way for every source. MET's separate 6-hour extremes are not used.

The daily forecast is capped at 10 days.

## Considered Options

- **Cutting each source off at its last one-hour interval:** MET's daily forecast would shrink to about 3 days.
- **Separate lists for hourly and longer intervals:** two code paths in the cache, `buildForecast` and the daily calculation for no gain.
- **Using each source's own daily values where it has them:** inconsistent meanings across sources, and caching by time zone.

## Consequences

- A day whose evening interval crosses midnight (e.g. MET's 19:00–01:00 in Finland) gets that interval's whole precipitation total.
- Daily minimum and maximum from 6-hour intervals can miss the true extremes between them.
