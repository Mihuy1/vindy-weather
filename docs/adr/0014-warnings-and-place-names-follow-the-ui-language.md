# Warnings and place names follow the UI language when the source has it

Vindy Weather's own text is translated, but warnings and place names come from sources. FMI, SMHI and MET Norway publish warnings in their own countries' languages as well as English, and the geocoders give local names ("Tukholma", "Helsingfors", "Prag"). So `/api/warnings`, `/api/search`, `/api/place` and `/api/reverse` take the UI language as `lang`, and each answers in it when the source has it, otherwise in English. A Finnish UI therefore shows FMI's warnings in Finnish but SMHI's in English, because SMHI has only Swedish and English. Areas and other source text are shown exactly as the source gives them, never translated by the app.

For warnings, an adapter keeps each warning's text in every language its source returns in one response, inside the same cache entry as today, and the route picks the language. FMI, SMHI, MeteoAlarm and DWD (via Bright Sky) already return all their languages at once, so translation costs them no extra upstream requests. MET Norway answers in one language per request, so its point cache is keyed by language too.

Saved places with an Open-Meteo id have their name looked up by id in the UI language through `/api/place`, cached per id and language, with the saved name as the fallback while loading, offline, on error or when the source has no name for it; the stored name is not overwritten. The current location has no Open-Meteo id and is reverse-geocoded again through `/api/reverse` when the UI language changes, as well as when it moves. Places without an Open-Meteo id that are not the current location keep their saved name. Country names come from `Intl` in the UI language instead of from source text.

## Considered Options

- **Translate the app's own text only:** simpler, but a Finnish UI would show FMI's warnings in English although FMI writes them in Finnish.
- **Cache warnings once per language:** each feed would be parsed and stored up to three times for the same response.
- **Keep saved places in the name they were added with:** avoids a lookup per place, but switching the UI language leaves saved places and the current location in the old language; caching per id and language keeps the cost to one lookup per shown place per language.
