# NWS uses the hourly forecast, not the raw grid data

The NWS adapter looks up the place's grid cell with `/points` (cached for 24 hours) and reads that cell's `/forecast/hourly`. The condition comes from the hour's icon code, with the intensity taken from the words "Light" and "Heavy" in `shortForecast`. The hourly forecast has no precipitation amount, gusts, pressure or cloud cover, so US forecasts leave those fields out, and their daily forecast has no precipitation total.

## Considered Options

- **The raw `/gridpoints` data:** it has numeric intensity, gusts and precipitation amounts, but each layer uses its own interval lengths (precipitation mostly 6 hours), and the condition would have to be built by our own logic from the `weather` and `skyCover` layers. That's much more code, and closer to making up a source symbol than mapping one.

## Consequences

- If the missing precipitation totals matter in daily use, switching to the raw grid means rewriting the adapter.
