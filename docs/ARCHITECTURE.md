# Architektur und technische Grenzen

Stand: **10.12.2026 · Anwendung 0.4.0**.

## Komponenten

```mermaid
flowchart LR
  Client[Smartphone / TV / Admin] -->|HTTPS| Nginx
  Nginx -->|Unix-Socket| PHP[PHP-FPM · vsta]
  PHP --> DB[(SQLite · private Daten)]
  PHP --> Files[Private PDF- und Folienablage]
  Worker[PDF-Koordinator · root] -->|Auftrag über CLI| PHPCLI[PHP CLI · vsta]
  PHPCLI --> DB
  Worker -->|isolierter systemd-Job| Renderer[Python + Poppler · vsta-render]
  Renderer --> Result[Begrenzte temporäre Ausgabe]
  Worker --> Files
```

Das Frontend ist Vanilla JavaScript ohne Buildprozess. `public/index.php` liefert HTML und Inhalts-Hashes für Assets. `public/api.php` verwendet einen `action`-Parameter für Zustandsabrufe und Schreibaktionen; es ist keine versionierte REST-API. Normales Polling läuft etwa alle fünf Sekunden, aktive Präsentationen/Bühne etwa alle zwei Sekunden. Hintergrundtabs pausieren. Netzwerk- und Browserlatenz verhindern exakte Gleichzeitigkeit.

Der Server prüft Sitzung, Rolle, CSRF, Herkunft und den Eventzustand. Ein versteckter Button ist keine Zugriffskontrolle. Schreibaktionen werden transaktional koordiniert; Versions-/Generationswerte verhindern, dass alte Ansichten neuere Zustände überschreiben.

## Daten und API

SQLite liegt außerhalb von `public/`. Zentrale Tabellen sind unter anderem `users`, `user_accounts`, `event`, `settings`, `presentation_uploads`, `player_recordings`, `recording_phrases` und `recording_phrase_choices`; weitere Tabellen halten Bewertungen, Worttipps, Bingo, Wahlen und Zwischenfragen. Die Schemaerzeugung und Erweiterungen stehen in `app/bootstrap.php` sowie den Domänenmodulen.

| Einstieg | Aufgabe |
| --- | --- |
| `GET api.php?action=state` | Rollenspezifischer Zustand, keine öffentlichen Audio-BLOBs |
| `POST api.php?action=…` | JSON-Schreibaktionen mit Sitzungs-/CSRF-/Rollenprüfung |
| `POST upload.php` | Authentifizierter Rohdaten-Upload, eigene Header/Versionen und serverseitige Limits |
| `GET slide.php` | Berechtigte Folienausgabe statt öffentlicher Uploadverzeichnisse |
| `GET api.php?action=recording` | Audio nur für Eigentümer bzw. berechtigte Admins, mit Version |
| `/docs` | Vollständige gepflegte API-/Datenmodell-Dokumentation nach Anmeldung |

Für konkrete Payloads und alle Aktionen siehe `app/docs-content.php` beziehungsweise die angemeldete `/docs`-Ansicht. Diese Datei enthält Projektdokumentation, keine echten Benutzer oder Zugangsdaten.

## PDF-Verarbeitung

Nur PDFs bis 40 MiB und 60 Seiten werden akzeptiert. Der Koordinator läuft privilegiert, damit er isolierte Jobs und begrenzte Dateisysteme erstellen kann. Die Dokumentparser selbst laufen unter `vsta-render` ohne Netzwerk, ohne Zugriff auf private App-/TLS-Daten und mit Zeit-/RAM-/Schreiblimits. Poppler erzeugt JPEG-Seiten; Animationen und PowerPoint-Konvertierung gibt es nicht.

Koordinator und Skripte müssen root-eigen und für Web-/Renderer-Konten schreibgeschützt bleiben. Die Isolation setzt Linux/systemd und passende Kernel-Funktionen voraus und muss auf dem Zielserver überprüft werden.

## Aufnahme und Wiedergabe

Aufnahme im Browser über getUserMedia/MediaRecorder. Nach Dekodierung wird in Mono-PCM-WAV mit 24 kHz und 16 Bit gespeichert. Entwürfe bleiben im Browser, bis sie bestätigt werden. Der Server prüft Format, Dauer, Berechtigung und Version. Die Admin-Einstellung erlaubt 1–30 Sekunden; vorhandene längere Aufnahmen werden bei späterer Limitverringerung nicht abgeschnitten.

Version 0.3.0 ergänzt einen **Wiedergabeausgleich** für Bühne und Admin-Probehören: geschätzter aktiver RMS-Pegel in 100-ms-Blöcken, Ziel −22 dBFS, höchstens +18 dB Anhebung, Sample-Peak-Grenze −2 dBFS. Stille wird über ein absolutes/relatives Gate aus der Schätzung genommen. Pro Clip wird ein fester Gain vor dem normalen Lautstärkeregler eingesetzt; maximal zehn dekodierte Clips bleiben versionsgebunden im Cache.

Der Ausgleich ist standardmäßig aktiv und in der jeweiligen Ansicht abschaltbar. Original-Audio, Upload und Datenbank ändern sich dabei nicht. Die eigene Aufnahmevorschau und der persönliche gespeicherte Profilplayer bleiben im Originalpegel. Das Verfahren ist keine LUFS-/True-Peak-Normalisierung und keine Rauschunterdrückung; extrem leise oder stark verrauschte Aufnahmen können weiterhin abweichen.

## Sicherheit und Rechte

Argon2id mit von PHP erzeugtem individuellem Salt; Kennwort und Registrierungscode werden nicht im Klartext gespeichert. Sitzungen haben serverseitige Ablauf-/Widerrufsregeln. Kennwortreset erzwingt einen eigenen Kennwortwechsel. Admins sind getrennte technische Konten und dürfen nicht gleichzeitig als Spieler auftreten.

CSRF-/Origin-Prüfungen, parametrisierte SQL-Abfragen, HTML-Escaping, CSP und feste Nginx-Routen ergänzen Rollen-/Zustandsprüfungen. Zugriffsschutz gilt auch für Urkunden, Dokumentation, Folien und Aufnahmen. Rate-Limits, Fragenkontingente, Dateigrößen- und Ressourcenlimits begrenzen Missbrauch, ersetzen aber keinen sicheren Betrieb.

`scripts/check-production.php` prüft die Konfiguration lesend als Dienstbenutzer. Seine PHP-Baseline ist datiert; aktuelle Herstellerupdates müssen zusätzlich geprüft werden. Quellcode und Beschreibung sind kein unabhängiges Audit und keine Garantie, dass keine Sicherheitslücken bestehen.

## Testumfang und Grenzen

`node --test --test-concurrency=2 tests/*.test.mjs` prüft die PHP-API über lokale isolierte Instanzen. Erforderlich sind Node 22+ und PHP mit PDO SQLite/mbstring/Argon2id. Beispielkennwörter in Testdateien sind synthetische Fixtures und keine echten Zugänge. Die mitgelieferte SecLists-Datei ist eine öffentliche lokale Kennwort-Sperrliste.

Browserprüfungen `*.browser.mjs` verwenden eine separat eingerichtete Playwright-Runtime und teils feste Windows-Pfade. Python-/PDF-Prüfungen benötigen je nach Datei zusätzliche Werkzeuge wie Poppler, PDF-Bibliotheken oder eine Linux-systemd-Testmaschine. Diese Skripte sind vorhandene Entwicklungsprüfungen, keine vollständig portable CI-Pipeline. Sie sollen ausschließlich gegen isolierte Testdaten laufen.

Für Version 0.3.0 wurden Pegelberechnung, Audio-API, geschützte Dokumentation, Sound-Warteschlange, Gain-Schalter, Lautstärke/Stummschaltung, Audio-Lebenszyklus, Aufnahme und persönliche Wiedergabe geprüft. Chromium rendert dabei auch tatsächliche Audiodaten. Die verwendete Windows-WebKit-Umgebung unterstützt Web Audio nicht; dort lassen sich nur Oberfläche und Fehlermeldungen prüfen. Browseremulation und synthetischer Mikrofoneingang ersetzen keinen Test auf echten iPhones/Android-Geräten.

Individuelle Deployment-Protokolle, Geheimnisse, Live-Daten, Testdatenbanken, Browserprofile und erzeugte Vorschauen gehören nicht ins Repository.

## Pizzabestellung (0.4.0)

Admin-Schalter `pizza-settings`, Spielerantwort `pizza-order`, Tabelle `pizza_orders` mit eigener Versionsnummer je Antwort. Der Wert `size=none` ist eine ausdrückliche Absage und erfüllt die Antwortpflicht; dabei wird der Wunschtext geleert. Die Pflicht wird im reduzierten Spielerzustand und bei Schreibaktionen unter dem Eventlock geprüft. Admins sind ausgenommen. Default aus; keine Änderungen an alten Tabellen beim Update.
