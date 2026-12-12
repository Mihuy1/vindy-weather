# Warnings and place names follow the UI language when the source has it

Vindy Weather's own text is translated, but warnings and place names come from sources. FMI, SMHI and MET Norway publish warnings in their own countries' languages as well as English, and the geocoders give local names ("Tukholma", "Helsingfors"). So `/api/warnings`, `/api/search` and `/api/reverse` take the UI language as `lang`, and each answers in it when the source has it, otherwise in English. A Finnish UI therefore shows FMI's warnings in Finnish but SMHI's in English, because SMHI has only Swedish and English. Areas and other source text are shown exactly as the source gives them, never translated by the app.

For warnings, an adapter keeps each warning's text in every language its source returns in one response, inside the same cache entry as today, and the route picks the language. FMI, SMHI, MeteoAlarm and DWD (via Bright Sky) already return all their languages at once, so translation costs them no extra upstream requests. MET Norway answers in one language per request, so its point cache is keyed by language too.

Saved places keep the name they were added with, and the current location is renamed only when it moves. Country names come from `Intl` in the UI language instead of from source text.

## Considered Options

- **Translate the app's own text only:** simpler, but a Finnish UI would show FMI's warnings in English although FMI writes them in Finnish.
- **Cache warnings once per language:** each feed would be parsed and stored up to three times for the same response.
- **Rename saved places when the language changes:** possible through each place's Open-Meteo id, but it costs a request per place for little gain.
