# EMS Dashboard instellen

Stel `dashboard_password` in op minimaal 12 tekens en start de app. Laat `ha_url` en `ha_token` leeg voor de automatische Home Assistant-koppeling.

Open via de zijbalk of `http://HOME_ASSISTANT_IP:8099` en log in met je dashboardwachtwoord. Kies bij Instellingen je energiesensoren. De standaardselectie past bij de installatie van de eigenaar; andere gebruikers moeten die aanpassen.

Een externe Home Assistant koppelen kan met `ha_url` (zonder `/api`) en `ha_token`. Gebruik beide samen. Tokenwaarden zijn geheim en blijven op de server. Plaats geen token in issues of screenshots.

Gebruik een VPN of HTTPS reverse proxy voor internettoegang. Alleen buiten de Home Assistant-interface kijken kan al via de eigen webpoort op je thuisnetwerk.

Het dashboard leest gegevens; bestaande EMS-regels blijven de apparaten aansturen. Ontbrekende metingen verschijnen als een streepje. Zonder koppeling toont het dashboard duidelijk gemarkeerde voorbeelddata.

## Live gegevens en indeling

Home Assistant stuurt wijzigingen via WebSocket naar de app. Je browser ontvangt deze direct via een beveiligde eventstream. Bij een onderbreking verschijnt een verbindingsmelding en probeert de app opnieuw te verbinden.

- **Overzicht:** live vermogen, EMS-besluit, dagbalans, kosten, drie accu's en de Leaf.
- **Inzicht:** stroom- en gaskosten voor vandaag en deze maand, plus vermogenshistorie.
- **Apparaten:** individuele accu's, opgeslagen energie en laadstatus en doelen van de auto.
- **Planning:** werkelijke EMS-besluiten en afzonderlijk de EMHASS-kwartierprognose.
- **Instellingen:** sensorkoppelingen, beschikbaarheid, kleurenschema en minder effecten.

Dagelijkse netafname en teruglevering kunnen uit de cumulatieve P1-meters worden berekend. Laat hiervoor de twee dagelijkse koppelingen leeg. De daggrens gebruikt Europe/Amsterdam. Kosten omvatten alleen de gekoppelde variabele kosten; ontbrekende bedragen worden niet als nul geteld.
