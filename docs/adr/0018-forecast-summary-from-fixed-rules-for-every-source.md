# Forecast summary: written by fixed rules, the same for every source

The forecast summary (a sentence or two about the next 24 hours, such as "Snow until around 11 PM, then cloudy overnight. Low −8°.", or about a single local calendar day, such as "Cloudy overnight, rain in the morning. High 7°, low −1°.") is written by Vindy Weather's own fixed rules from the place source's forecast intervals, the same way for every source. Single-day summaries (used for Tomorrow and in the day sheet) cover 1-, 3- and 6-hour forecast intervals using day parts only with no clock times, ending with both the day's high and low (which the renderer can omit when the day sheet header already shows them). It is not written by an AI model, and NWS's own forecast text isn't used. Core turns the hours and the current time into a language-free description (what happens, when, how likely); the web app turns that into a sentence. It runs on the device from the forecast already there, so it moves along with the clock and works offline on a cached forecast, and the API doesn't change. The approach follows Dark Sky's (rules emit a structured expression, each language renders it), which Pirate Weather and the classic data-to-text research (SumTime) share: readers there preferred consistent rule-written forecasts to human-written ones.

- **The text follows the icons.** Only hours whose condition is a precipitation condition count as wet. A cloudy hour with a 40% precipitation chance never makes the summary say "rain", even though the hourly forecast shows its chance; the chance only picks the wording ("slight chance of" under 30%, "chance of" under 60%, plain from 60% or with no chance from the source). Rain, sleet or snow strength comes from the condition, never from mm/h, so the text can't contradict an icon.
- **Same rule for every source.** NWS writes its own text per point (`detailedForecast`), but only in English, in 12-hour periods, and with every number repeated. Using it would make NWS places read differently from every other place.
- English first. In another UI language the summary is hidden until that language has its wording, rather than shown in English.

## Considered Options

- **An AI model writing the summary.** Google's Pixel Weather does this, and users report summaries that contradict the numbers. Studies of small open models on data-to-text found a factual error in most outputs, and small models are weak at Finnish grammar. In the browser a model is a 350 MB–1 GB download that iOS Safari tends to kill; Cloudflare's free Workers AI quota and a self-hosted model only cover some deployments, against PRD principles 7 and 8. Kept as a possible later extra: a model may only reword the rule's sentence, and its output is thrown away unless every number and time matches.
- **Small older text models (T5 and similar).** 100–400+ MB, and known to invent or drop numbers.
- **A grammar engine (Grammatical Framework, an inflection library for Finnish).** Heavy for the few dozen words a weather summary needs; a small per-language table of word forms does the job.
- **Each source's own text where it has one.** Only NWS has per-point text, and only in English.

## Consequences

- The next-hour summary ("rain starting in 15 min") is left for later: only MET Norway and Open-Meteo give the minute-level data it needs, and the hourly summary must work the same way for every source.
- Every rule threshold (chance steps, wind bands, day parts) is fixed in one place and covered by forecast-in, sentence-out tests.
