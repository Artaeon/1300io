<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/logo-white.svg">
  <img alt="1300.io" src="client/public/logo.svg" width="182">
</picture>

# Objektsicherheit für Wohngebäude

Mit **1300.io** bereiten Hausverwaltungen Begehungen vor, erfassen Mängel am Handy und verfolgen die Behebung bis zur nächsten Prüfung. Die deutschsprachige Web-App läuft auf dem eigenen Server.

[Loslegen](#lokal-starten) · [Mobile Begehung](docs/screenshots/inspection-mobile.png) · [Betrieb](docs/DEPLOYMENT.md) · [Mitmachen](CONTRIBUTING.md) · [MIT-Lizenz](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/objects-dark.png">
  <img alt="Objektübersicht mit Adresssuche, offenen Mängeln und Prüfterminen für drei Beispielhäuser" src="docs/screenshots/objects-desktop.png" width="100%">
</picture>

## Zwei Stiegen, ein Prüfpunkt

In **Stiege A** wackelt der Handlauf. In **Stiege B** fehlt die Endkappe. Beide Mängel gehören zur gleichen Frage. In 1300.io bekommt jeder einen eigenen Eintrag mit Ort, Foto, Zuständigkeit und Frist.

Bei der nächsten Begehung ist der Handlauf wieder fest. Das Prüfteam bestätigt die Behebung für Stiege A. Erst beim Abschluss der Prüfung ändert sich das Mängelverzeichnis. Stiege B bleibt offen. Der alte Bericht dokumentiert weiterhin beide Mängel.

| Vorbereiten | Vor Ort prüfen | Nachverfolgen |
| --- | --- | --- |
| [Objekt suchen](docs/screenshots/objects-mobile.png), Prüfpunkte für das Haus auswählen und QR-Code abrufen. | [Begehung starten](docs/screenshots/inspection-mobile.png), Fotos ergänzen und frühere Mängel einzeln prüfen. | [Offene Mängel ansehen](docs/screenshots/findings-desktop.png) und abgeschlossene Prüfungen als PDF oder CSV exportieren. |

**Im Funkloch** speichert der geöffnete Entwurf Antworten und Fotos im Browser. Sobald die Verbindung zurückkehrt, synchronisiert die App die Änderungen. Zum Laden, erneuten Öffnen und Abschließen ist eine Verbindung nötig. Bis zur Bestätigung dasselbe Gerät und Browserprofil verwenden und die Websitedaten behalten. Pro Entwurf sollte nur eine Person gleichzeitig arbeiten.

**Zum fachlichen Umfang** gehört eine an Begehungen nach ÖNORM B 1300 orientierte Beispielcheckliste mit 55 Fragen in 11 Bereichen. Die Vorlage ist kein Normtext und bescheinigt keine Konformität. Vor dem Einsatz Prüfumfang, Intervalle und Zuständigkeiten für jedes Gebäude fachlich festlegen. Der Fragenkatalog gilt für die ganze Installation. Die Auswahl der Prüfpunkte erfolgt je Objekt.

## Lokal starten

Docker mit Compose und OpenSSL genügen für die lokale Entwicklung. Vor dem ersten Start die Einrichtung vor fremdem Zugriff schützen. Die erste Person unter `/setup` legt die Organisation und ihr Administratorkonto an.

Im Stammverzeichnis eines frischen Checkouts die lokale Konfiguration **einmalig** erzeugen. Das Kommando behält eine vorhandene `.env` bei.

```sh
if [ ! -e .env ]; then
  (umask 077 && secret=$(openssl rand -hex 32) && sed "s/^JWT_SECRET=.*/JWT_SECRET=$secret/" .env.example > .env)
fi
docker compose up -d --build
docker compose logs -f server
```

Sobald der Server bereit ist, die Loganzeige mit **Strg+C** beenden. Im leeren System den Beispielkatalog einspielen.

```sh
docker compose exec server npm run db:seed
```

[Einrichtung öffnen](http://localhost:5173/setup) und ein eigenes Konto anlegen. Die öffentliche Registrierung ist in der Vorlage ausgeschaltet. Weitere Konten lassen sich in der Verwaltung anlegen.

### Den Fall mit den zwei Stiegen ausprobieren

Nach der Einrichtung in einer lokalen Entwicklungsumgebung mit genau einer Organisation und leerer Objektliste ausführen.

```sh
docker compose exec server npm run db:seed:demo
```

Die [Übersicht](http://localhost:5173/) neu laden und **Musterhof 1** öffnen. Die Demo enthält drei fiktive Objekte, zwei Prüfberichte und die beiden offenen Mängel. Mit `docker compose down` die Dienste stoppen. Die Datenbank bleibt im lokalen Volume erhalten.

<details>
<summary>Entwicklung direkt mit Node.js und PostgreSQL</summary>

Node.js 22, npm ab Version 10 und eine eigene, leere PostgreSQL-Entwicklungsdatenbank verwenden. Die lokalen Entwicklungsserver sind standardmäßig nur auf diesem Rechner erreichbar.

```sh
npm ci
npm ci --prefix server
npm ci --prefix client
npm run db:generate --prefix server
```

Die Verbindungsadresse als `DATABASE_URL` im Terminal setzen. Für einen späteren Neustart denselben geheimen Schlüssel aus der lokalen Umgebung laden.

```sh
export JWT_SECRET="$(openssl rand -hex 32)"
export ALLOW_REGISTRATION=false
export NODE_ENV=development
npm run db:migrate:deploy --prefix server
npm run db:seed --prefix server
npm run dev:server
```

Im zweiten Terminal `npm run dev:client` starten. Die Einrichtung erfolgt ebenfalls unter [localhost:5173/setup](http://localhost:5173/setup). Vite leitet API und Fotozugriffe an Port 3000 weiter.

</details>

## Betrieb und Updates

- Die [Anleitung für Installation und Updates](docs/DEPLOYMENT.md) führt durch TLS, Konfiguration, Einrichtung und Migration. Vor dem ersten produktiven Einsatz die Betreiberangaben aus [der Vorlage](.env.example) prüfen und den Mailversand einrichten.
- Vor einem Upgrade PostgreSQL und die zugehörigen Fotos gemeinsam sichern. Alte Prüfungen erhalten den noch verfügbaren Stand der Stammdaten zum Upgradezeitpunkt. Vorläufige Änderungen aus alten Entwürfen werden im Mängelverzeichnis korrigiert. Die Antworten bleiben erhalten.
- [Betriebshandbuch](docs/RUNBOOK.md) und [Architektur](docs/ARCHITECTURE.md) erklären Wiederherstellung, Rollen und die Speicherung von Entwürfen. Die API-Dokumentation ist lokal unter [Swagger UI](http://127.0.0.1:3000/api/docs) verfügbar.

## Beitragen

Das Projekt verwendet React, Vite, Express, TypeScript, Prisma und PostgreSQL. [Entwicklungsleitfaden](CONTRIBUTING.md) und [Browsertests](e2e/README.md) beschreiben die lokalen Prüfungen. **Tests löschen die Daten ihrer Testdatenbank.** Nur eine separate Datenbank mit der Endung `_test` verwenden.

Für Issues, Tests und Screenshots ausschließlich erfundene Daten nutzen. Private Objektadressen, Kontaktdaten, Originalfotos, Berichte und Zugangsdaten gehören nicht ins öffentliche Repository. Sicherheitsprobleme bitte [vertraulich melden](SECURITY.md).

[Design und Bildmaterial](docs/DESIGN.md) · [Änderungen](CHANGELOG.md) · [MIT](LICENSE) · [Instrument Sans unter SIL OFL](client/public/fonts/instrument-sans-LICENSE.txt)

*1300.io is a self-hosted, German-language tool for residential building inspections. It tracks individual findings across visits and exports PDF and CSV reports. Contributions in English or German are welcome.*
