# Translations

Vindy Weather's own text comes in English, Finnish, Swedish and Norwegian Bokmål. This page records where the wording comes from, so a later edit doesn't make a term worse. Change a weather term only with a source that uses the new wording.

## Rules

- **Use the words the country's own weather service uses.** FMI (Ilmatieteen laitos) for Finnish, SMHI for Swedish, Yr and MET Norway for Norwegian. Where the official service has no term, use what the big commercial sites use: Foreca for Finnish, Klart.se and Foreca.se for Swedish.
- **Write for the language, not from the English.** Keys may be worded differently in each language, as long as every language file has the same keys, placeholders and plural forms as English.
- **Never inflect an interpolated name.** Finnish and Swedish would need case endings or a genitive on `{{source}}` or `{{name}}`, so those strings are reworded instead, for example *Varoitukset: {{source}}* and *Varningar från {{source}}*.
- **Wind directions** in `wind.directions` are written to follow `wind.from` only: Finnish uses the ablative (*lounaasta*), Swedish the form after *från* (*sydväst*).
- **The forecast summary is English only for now** ([ADR 0018](adr/0018-forecast-summary-from-fixed-rules-for-every-source.md)) and hidden in the other languages. When a language gets it, its wording follows that country's weather service like everything else here.
- **Text that a source's terms fix stays as written.** MeteoAlarm's notice is in English in every language, and so are Met Éireann's copyright line and disclaimer and Tailte Éireann's boundary disclaimer, which come from core rather than the language files. SMHI's notice is SMHI's own Swedish sentence in Swedish, and a translation of it in the other languages.

## Decisions

- **Source names:** a source's name is localised only in its own country's languages. Finnish shows FMI as *Ilmatieteen laitos*, and Norwegian shows MET Norway as *Meteorologisk institutt*. Every other name stays as it is everywhere.
- **Aggregator** is translated as "several models" (*Useita malleja*, *Flera modeller*, *Flere modeller*), not as a word for "aggregator" or "several sources", because an aggregator blends weather models and "source" means something else in the app.
- **Cloud levels:** the app has five, and the official scales differ. Finnish follows FMI's symbols, Swedish SMHI's (*Mycket moln* for mostly cloudy, *Mulet* for overcast), and Norwegian Yr's four levels plus *Overskyet* for overcast (*Skyet* for mostly cloudy).
- **Swedish forecast intervals:** *Var {{hours}}:e timme*. The value is only ever 3, 6 or 12, which all take *:e*.
- **Mid-sentence "today":** `daily.todayInLabel` gives the form used inside sentence-style labels such as `daySheet.chartLabel` (*tänään*, *idag*, *i dag*; *Today* in English, where it starts the label).
- **Dry (no precipitation):** *Poutaa* (FMI), *Uppehåll* (SMHI), *Opphold* (Yr / MET Norway) for the day sheet's zero-precipitation readout when both accumulation and precipitation chance are known zero.
- **Finland-Swedish:** one Swedish file for Sweden and Finland, in Sweden-Swedish, as SMHI writes it. FMI's Swedish site (*Meteorologiska institutet*) agrees on nearly every weather term.
- **MeteoAlarm's name** is never inflected either: Finnish links to the full warning *MeteoAlarm-sivustolla* ("on the MeteoAlarm site") instead of *MeteoAlarmissa*.
- **Nynorsk** is not yet translated. A browser set to `nn` gets Bokmål.

## Main sources (researched 2026-12-12)

- **Finnish:** FMI's weather symbol table (https://www.ilmatieteenlaitos.fi/latauspalvelun-pikaohje), FMI's local forecast (https://www.ilmatieteenlaitos.fi/saa/helsinki) and warnings pages (https://www.ilmatieteenlaitos.fi/varoitukset), Foreca's symbol guide (https://www.foreca.fi/ohjeet#symbolit). Where FMI and Foreca differ (*Enimmäkseen selkeää* against *Melkein selkeää*), FMI wins.
- **Swedish:** SMHI's symbols (https://www.smhi.se/kunskapsbanken/meteorologi/vaderprognoser/vad-betyder-smhis-vadersymboler) and weather words (https://www.smhi.se/kunskapsbanken/meteorologi/vaderprognoser/vadersprak-vad-betyder-orden), SMHI's warnings API (headings *Vad händer?* and *Vad ska jag tänka på?*), FMI's Swedish symbols (https://sv.ilmatieteenlaitos.fi/vadersymbolerna), Klart.se and Foreca.se.
- **Norwegian:** Yr's own interface text (https://www.yr.no/nb), MET Norway's weather symbol legend, Varsom's *farevarsel* wording, and SNL for *underkjølt regn*.

Not yet checked by a native speaker: Swedish and Norwegian (including radar labels). The least certain terms are *Dis* (haze), *Damm*/*Støv* (dust), *Hagelskurar*/*Haglbyger* (hail showers), and the Finnish *Utua* (haze; *Auerta* is the technical term).

## Current terms

| Condition | English | Finnish | Swedish | Norwegian Bokmål |
|---|---|---|---|---|
| `clear` | Clear | Selkeää | Klart | Klarvær |
| `mostly-clear` | Mostly clear | Enimmäkseen selkeää | Mest klart | Lettskyet |
| `partly-cloudy` | Partly cloudy | Puolipilvistä | Halvklart | Delvis skyet |
| `mostly-cloudy` | Mostly cloudy | Enimmäkseen pilvistä | Mycket moln | Skyet |
| `overcast` | Overcast | Pilvistä | Mulet | Overskyet |
| `haze` | Haze | Utua | Dis | Dis |
| `fog` | Fog | Sumua | Dimma | Tåke |
| `dust` | Dust | Pölyä | Damm | Støv |
| `smoke` | Smoke | Savua | Rök | Røyk |
| `drizzle` | Drizzle | Tihkusadetta | Duggregn | Duskregn |
| `light-rain-showers` | Light rain showers | Heikkoja sadekuuroja | Lätta regnskurar | Lette regnbyger |
| `light-rain` | Light rain | Heikkoa vesisadetta | Lätt regn | Lett regn |
| `light-sleet-showers` | Light sleet showers | Heikkoja räntäkuuroja | Lätta byar av regn och snö | Lette sluddbyger |
| `light-sleet` | Light sleet | Heikkoa räntäsadetta | Lätt snöblandat regn | Lett sludd |
| `light-snow-showers` | Light snow showers | Heikkoja lumikuuroja | Lätta snöbyar | Lette snøbyger |
| `light-snow` | Light snow | Heikkoa lumisadetta | Lätt snöfall | Lett snø |
| `rain-showers` | Rain showers | Sadekuuroja | Regnskurar | Regnbyger |
| `rain` | Rain | Vesisadetta | Regn | Regn |
| `sleet-showers` | Sleet showers | Räntäkuuroja | Byar av regn och snö | Sluddbyger |
| `sleet` | Sleet | Räntäsadetta | Snöblandat regn | Sludd |
| `snow-showers` | Snow showers | Lumikuuroja | Snöbyar | Snøbyger |
| `snow` | Snow | Lumisadetta | Snöfall | Snø |
| `heavy-rain-showers` | Heavy rain showers | Voimakkaita sadekuuroja | Kraftiga regnskurar | Kraftige regnbyger |
| `heavy-rain` | Heavy rain | Voimakasta vesisadetta | Kraftigt regn | Kraftig regn |
| `heavy-sleet-showers` | Heavy sleet showers | Voimakkaita räntäkuuroja | Kraftiga byar av regn och snö | Kraftige sluddbyger |
| `heavy-sleet` | Heavy sleet | Voimakasta räntäsadetta | Kraftigt snöblandat regn | Kraftig sludd |
| `heavy-snow-showers` | Heavy snow showers | Voimakkaita lumikuuroja | Kraftiga snöbyar | Kraftige snøbyger |
| `heavy-snow` | Heavy snow | Runsasta lumisadetta | Ymnigt snöfall | Kraftig snø |
| `hail-showers` | Hail showers | Raekuuroja | Hagelskurar | Haglbyger |
| `freezing-drizzle` | Freezing drizzle | Jäätävää tihkua | Underkylt duggregn | Underkjølt duskregn |
| `freezing-rain` | Freezing rain | Jäätävää sadetta | Underkylt regn | Underkjølt regn |
| `thundershowers` | Thundershowers | Ukkoskuuroja | Åskskurar | Regnbyger og torden |

| Term | English | Finnish | Swedish | Norwegian Bokmål |
|---|---|---|---|---|
| Feels like | Feels like | Tuntuu kuin | Känns som | Føles som |
| Gusts | Gusts | Puuskat | Byvind | Vindkast |
| Precipitation | Precipitation | Sade | Nederbörd | Nedbør |
| Dry (no precipitation) | Dry | Poutaa | Uppehåll | Opphold |
| Precipitation chance | Chance | Todennäköisyys | Sannolikhet | Nedbørsjanse |
| Humidity | Humidity | Ilmankosteus | Luftfuktighet | Luftfuktighet |
| Pressure | Pressure | Ilmanpaine | Lufttryck | Lufttrykk |
| Cloud cover | Cloud cover | Pilvisyys | Molnighet | Skydekke |
| Warnings | Warnings | Varoitukset | Varningar | Farevarsler |
| Yellow warning | Yellow warning | Keltainen varoitus | Gul varning | Gult farevarsel |
| What to expect | What to expect | Odotettavissa | Vad händer? | Hva du kan vente |
| What to do | What to do | Toimintaohjeet | Vad ska jag tänka på? | Hva du bør gjøre |
| Link to a MeteoAlarm warning | Full warning on MeteoAlarm | Koko varoitus MeteoAlarm-sivustolla | Hela varningen på MeteoAlarm | Hele farevarselet på MeteoAlarm |
| Radar map title | Rain radar | Sadetutka | Nederbördsradar | Nedbørsradar |
| Radar loop play | Play radar loop | Toista tutka-animaatio | Spela upp radaranimationen | Spill av radaranimasjonen |
| Radar legend, light to heavy | Light / Heavy | Heikko / Voimakas | Lätt / Kraftig | Lett / Kraftig |
| Until further notice | Until further notice | Toistaiseksi | Tills vidare | Inntil videre |
| Official | Official · {{country}} | Virallinen · {{country}} | Officiell · {{country}} | Offisiell · {{country}} |
| Aggregator | Aggregator | Useita malleja | Flera modeller | Flere modeller |
