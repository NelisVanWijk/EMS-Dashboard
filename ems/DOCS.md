# EMS Dashboard instellen

Stel `dashboard_password` in op minimaal 12 tekens en start de app. Laat `ha_url` en `ha_token` leeg voor de automatische Home Assistant-koppeling.

Open via de zijbalk of `http://HOME_ASSISTANT_IP:8099` en log in met je dashboardwachtwoord. Kies bij Instellingen je energiesensoren. De standaardselectie past bij de installatie van de eigenaar; andere gebruikers moeten die aanpassen.

Een externe Home Assistant koppelen kan met `ha_url` (zonder `/api`) en `ha_token`. Gebruik beide samen. Tokenwaarden zijn geheim en blijven op de server. Plaats geen token in issues of screenshots.

Gebruik een VPN of HTTPS reverse proxy voor internettoegang. Alleen buiten de Home Assistant-interface kijken kan al via de eigen webpoort op je thuisnetwerk.

Het dashboard leest gegevens; bestaande EMS-regels blijven de apparaten aansturen. Ontbrekende metingen verschijnen als een streepje. Zonder koppeling toont het dashboard duidelijk gemarkeerde voorbeelddata.
