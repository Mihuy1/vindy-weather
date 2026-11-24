# Shared condition taxonomy and daily weather aggregation

`packages/core` defines one shared list of weather `CONDITIONS` based on FMI SmartSymbol and the Meteocons icon set, ordered from least to most severe: sky cover (`clear` through `overcast`), visibility obscurations (`haze`, `fog`, `dust`, `smoke`), then intensity first (`light` < moderate < `heavy`), then precipitation type at the same intensity (`rain` < `sleet` < `snow`, because snow affects travel most), with hazards (`hail-showers`, `freezing-drizzle`, `freezing-rain`, `thundershowers`) on top. Day and night are not separate conditions; each hourly point carries an `isDaylight` flag instead. New conditions are added only when an adapter needs one that is missing, inserted at its place in the severity order.

When a source does not provide daily values, `dailyFromHourly` derives them from the source's own hourly points grouped by local calendar date in the place's IANA time zone:
- The daily condition is the most common condition during daytime hours (`06:00`–`18:00` local time, i.e. hours starting `06:00` through `17:00`), breaking ties toward the more severe condition.
- Partial days (the first day when past hours are unavailable, or the last day) with no daytime hours fall back to all available hours of that day.
- Missing hourly fields are never estimated; a daily field is omitted if no hour of that day provides it.

## Considered Options

- **Most severe condition of the day (Open-Meteo style):** a single brief shower makes an otherwise clear day look stormy.
- **Fixed hour snapshot (e.g. 15:00 local, FMI website style):** misses the dominant weather of the rest of the day and fails on partial days.
- **Separate day/night condition enums:** doubles the taxonomy and complicates daily tie-breaking.

## Consequences

- `CONDITIONS` array order is semantically meaningful (index equals severity) and must be preserved when adding new conditions.
- Daily aggregation runs on the source's own numbers only, staying consistent with [0004](0004-source-policy.md).
