# 1300.io im Einsatz

Das [Signet](../client/public/mark.svg) verbindet ein Haus und ein Häkchen. Der ausgesparte Strich bleibt auch als kleines Symbol sichtbar. Die [Wortmarke](../client/public/logo.svg) steht im Kopf der Anwendung. Auf dunklem Grund wird sie [weiß](../client/public/logo-white.svg) dargestellt. Beide Varianten sind als Pfade gezeichnet und benötigen keine installierte Schrift.

| Ansicht | Desktop | Mobil | Dunkel |
| --- | --- | --- | --- |
| Objekte | [Öffnen](screenshots/objects-desktop.png) | [Öffnen](screenshots/objects-mobile.png) | [Öffnen](screenshots/objects-dark.png) |
| Begehung | [Öffnen](screenshots/inspection-desktop.png) | [Öffnen](screenshots/inspection-mobile.png) | [Öffnen](screenshots/inspection-dark.png) |
| Mängel | [Öffnen](screenshots/findings-desktop.png) | [Öffnen](screenshots/findings-mobile.png) | [Öffnen](screenshots/findings-dark.png) |
| Anmeldung | [Öffnen](screenshots/login-desktop.png) | [Öffnen](screenshots/login-mobile.png) | [Öffnen](screenshots/login-dark.png) |

## Was die Oberfläche zeigen soll

- **Am Schreibtisch** stehen die Adresse und der nächste Arbeitsschritt im Vordergrund. Prüfdatum und offene Mängel sind getrennte Angaben. Auch ein kürzlich geprüftes Haus kann offene Mängel haben.
- **Im Stiegenhaus** brauchen die Antworten Platz. Das Hausmodell weicht dem Fragebogen. Der Speicherstatus bleibt sichtbar. Jeder frühere Mangel hat ein eigenes Feld zur Bestätigung der Behebung.
- **Bei der Übergabe** müssen Ort, Frist und Zuständigkeit eindeutig einem Mangel zugeordnet sein. Der Text benennt den Status auch ohne Farbe.

## Schrift und Farben

[Instrument Sans](../client/public/fonts/instrument-sans-LICENSE.txt) wird lokal als variable Schrift geladen. Die [CSS-Variablen](../client/src/brand.css) liefern die Werte für beide Darstellungen.

| Rolle | Hell | Dunkel |
| --- | --- | --- |
| Text | `#1C1C1E` | `#F6F6F8` |
| Hintergrund | `#FFFFFF` | `#141417` |
| Flächen | `#F6F7F9` | `#202126` |
| Akzent | `#2056E5` | `#8CAEFF` |
| Primäre Aktion | `#2056E5` | `#285CDF` |
| Offener Mangel | `#B6341B` | `#FF9178` |
| Bestätigung | `#13704B` | `#6BD6A7` |

Das [Hausmodell](../client/public/haus.webp) ist eine KI-generierte Illustration eines fiktiven Wohngebäudes. Es wird dekorativ eingesetzt.

## Screenshots reproduzieren

Die [Aufnahme](../take-screenshots.mjs) verwendet den gebauten Client mit festen Beispieldaten, blockiert externe Anfragen und benötigt weder Datenbank noch Benutzerkonto. Vor dem Build lokale Betreiberangaben und Umgebungsdateien aus dem Build-Kontext entfernen. Die Anleitung setzt [installierte Abhängigkeiten](../CONTRIBUTING.md) voraus.

```sh
npx playwright install chromium
npm run build
node take-screenshots.mjs
```

Alle erzeugten Abbildungen vor dem Commit auf Lesbarkeit und private Inhalte prüfen.
