# Stroom · EMS Dashboard

Een zelfstandig, Nederlandstalig energiedashboard voor Home Assistant. Desktop en mobiel, met een Apple-inspired Liquid Glass-interface gebaseerd op [apple-liquid-glass-for-all](https://github.com/Mori-17/apple-liquid-glass-for-all).

## Mogelijkheden

- Actuele PV, huisverbruik, netafname/teruglevering en batterijvermogen; live via Home Assistant WebSocket en Server-Sent Events naar de browser.
- Marstek-batterijniveau, Nissan Leaf/Zaptec-laadvermogen en Leaf-batterijniveau.
- Dagelijkse netafname en teruglevering, optionele gemeten PV-dagteller en dynamisch energietarief.
- 24 uur Recorder-historie voor PV, huis, net, batterij en Leaf; nieuwe meetpunten worden live toegevoegd.
- Instelbare sensorkoppeling en tekenconventies, persistent opgeslagen.
- Eigen wachtwoordlogin en server-side Home Assistant-token. Alleen leesacties naar Home Assistant.
- Expliciete voorbeeldmodus zonder configuratie. Onbeschikbare sensoren verschijnen als `—`, niet als nul.

Dit dashboard toont energiegegevens; de bestaande Home Assistant EMS-automatiseringen blijven verantwoordelijk voor de regeling. Het dashboard implementeert geen eigen laadoptimalisatie of apparaatbediening.

## Installeren als Home Assistant App (add-on)

1. Open **Instellingen → Apps → App Store → ⋮ → Repositories**. Oudere versies noemen dit Add-ons.
2. Voeg `https://github.com/NelisVanWijk/EMS-Dashboard` toe.
3. Installeer **EMS Dashboard**. De container wordt lokaal gebouwd voor amd64 of aarch64.
4. Stel bij Configuratie `dashboard_password` in op een eigen wachtwoord van minimaal 12 tekens.
5. Laat `ha_url` en `ha_token` leeg: de app gebruikt automatisch de Supervisor Core API.
6. Start de app. Open de webinterface vanuit Home Assistant of ga rechtstreeks naar `http://HOME_ASSISTANT_IP:8099`.
7. Log in met het dashboardwachtwoord. Controleer bij Instellingen de sensorkoppelingen.

Dezelfde login geldt binnen Ingress en op de eigen webpoort. Daardoor geeft een nagebootste Ingress-header geen toegang. Poort 8099 is instelbaar in het Netwerk-gedeelte van de app. De sensorkoppeling staat in de persistente `/data/mapping.json`.

## Lokaal draaien

Vereist Node.js 22 of nieuwer; geen npm-afhankelijkheden of frontend-build nodig.

```powershell
Copy-Item .env.example .env
# Bewerk .env en vul HA_URL, HA_TOKEN en DASHBOARD_PASSWORD in.
npm start
```

Open `http://127.0.0.1:8099`. Maak het token in je Home Assistant-gebruikersprofiel onder Beveiliging → Long-lived access tokens. Het token wordt uitsluitend door de server gebruikt, niet in de browser opgeslagen of teruggestuurd. `.env` en `data/` zijn uitgesloten van Git. Bewaar dit bestand privé; het token staat daarin als platte tekst.

Voor toegang vanuit je LAN: stel `HOST=0.0.0.0` in. Voor toegang vanaf internet: gebruik een VPN of een HTTPS reverse proxy; publiceer de HTTP-poort niet rechtstreeks. Stel bij een HTTPS-proxy ook `COOKIE_SECURE=true` in. De sessie verloopt na acht uur en wordt bij een herstart ongeldig.

## Docker

```sh
docker compose up -d --build
```

Vul eerst `.env` in. Docker gebruikt poort 8099 en een persistent volume voor de sensorkoppelingen.

## Sensoren en eenheden

De standaardkoppelingen in `ems/defaults.json` zijn gebaseerd op het bestaande Marstek-dashboard van de eigenaar en worden volledig overschreven wanneer je Instellingen opslaat. Gebruik in een andere installatie je eigen sensoren. Vermogen wordt van W naar kW omgerekend. Net: positief = afname; batterij: positief = ontladen. Je kunt beide tekenconventies omkeren.

Gebruik **dagelijkse** Wh/kWh-tellers voor de dagtotalen, geen voorspellingen. De PV-dagteller is gekoppeld aan de gemeten Fronius-dagopbrengst. Laat dagelijkse netafname en teruglevering leeg om deze uit de cumulatieve P1-tellers te berekenen sinds middernacht in Europe/Amsterdam, inclusief zomer-/wintertijd. Ontbrekende beginstanden geven geen verzonnen dagtotaal. De prijs moet in EUR/kWh of €/kWh worden aangeleverd. Recorder moet historie voor de geselecteerde sensoren bewaren. De historie gebruikt de huidige eenheid van die sensor; wijzig de sensoreenheid niet binnen het weergegeven tijdvenster.

## Vormgeving en toegankelijkheid

Liquid Glass Tier 2: begrensde CSS backdrop blur met aparte optische laag, subtiele highlight, tint en scherpe tekst. Zonder blur is er een ondoorzichtige fallback. Reduced motion, reduced transparency, high contrast, forced colors en een handmatige optie voor minder effecten worden ondersteund. Mobiel gebruikt een vaste navigatiebalk onderin; desktop een zijbalk. Dit is een eigen Apple-inspired implementatie, geen kopie van Apple's private renderer of upstream componentcode.

## Liveverbinding en schermen

De server onderhoudt een gedeeld `state_changed`-abonnement op Home Assistant. De browser ontvangt updates via `/api/events` (SSE), zonder periodiek alle staten op te vragen. Updates worden maximaal 120 ms gebundeld. Ping/pong bewaakt de verbinding; na uitval wordt opnieuw verbonden met een oplopende wachttijd. Alleen zolang de liveverbinding ontbreekt is er een herstelcontrole elke 30 seconden. Een proxy moet SSE doorlaten zonder buffering. De bestaande wachtwoordsessie beschermt de stream.

- **Overzicht:** energiestromen, gemeten dagtotalen, kosten en livegrafiek.
- **Inzicht:** stroomkosten, terugleververgoeding en gas voor vandaag/de kalendermaand. Geschat EMS-voordeel wordt apart gelabeld. Geen vaste kosten of abonnementen.
- **Apparaten:** drie Marstek-accu’s met verbinding, vermogen, opslag en SoC; Leaf/Zaptec met aansluiting, laaddoel en deadline.
- **Planning:** daadwerkelijke EMS-besluiten en apart gemarkeerde EMHASS-kwartierprognoses, maximaal 34 uur voor zover gepubliceerd. Schema’s ouder dan 35 minuten krijgen een waarschuwing. Ontbrekende kwartieren worden niet opgevuld.
- **Instellingen:** alle koppelingen gegroepeerd, statuscontrole, donker/licht/systeem en minder effecten.

De vormgeving volgt de navigatieprincipes uit [haider-nawaz/liquid-glass-skill](https://github.com/haider-nawaz/liquid-glass-skill) en de materialen van de eigen Youtarr Feed-webapp: glas voor bediening, solide gegevenspanelen, bewegende navigatieselectie en begrensde lichtreflectie. Native SwiftUI-rendering is niet beschikbaar in de browser.

## Verificatie

```sh
npm run check
npm test
docker build -t ems-dashboard ./ems
```

De tests controleren eenheden, ontbrekende waarden, login, loginbegrenzing, CSRF, sessies, persistente sensorkoppeling, geschiedenis, daggrenzen, kostenberekeningen, prognoses, WebSocket-updates en afscherming van het HA-token. Een voorbeeldworkflow staat in `docs/check-workflow.yml`. Kopieer deze naar `.github/workflows/check.yml` om GitHub Actions in te schakelen; publiceren daarvan vereist GitHub-toegang met workflowrechten. Een eerdere versie van de vijf schermen is gecontroleerd bij 320, 390, 768 en 1440 pixels. De laatste herinrichting is functioneel getest, maar wacht nog op een nieuwe visuele browsercontrole. Echte Home Assistant-data en pushupdates zijn lokaal getest. Installatie in Supervisor, de Docker-build en tests op fysieke mobiele apparaten staan nog open.

Technische referenties: [Home Assistant appconfiguratie](https://contributors.home-assistant.io/apps/reference/configuration/), [Supervisor Core API](https://contributors.home-assistant.io/apps/guides/communication/), [REST API](https://contributors.home-assistant.io/core/internals/rest-api/).
