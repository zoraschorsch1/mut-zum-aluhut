# Mut zum Aluhut

**Die mobile Begleit-App für euren Theorieabend.**

Drei geheime Wörter, gewagte Vorträge, kritische Zwischenfragen und ein Publikum mit Bewertungsauftrag. „Mut zum Aluhut“ begleitet den Abend vom ersten Login bis zur Urkunde – mit einer automatisch wechselnden TV-Bühne und dem Smartphone als Fernbedienung.

**Version 0.4.0 · Stand 10.12.2026**  
PHP · SQLite · Vanilla JavaScript · Nginx · Mobile First

**Neu in 0.4.0:** Der Admin kann eine Pizza-Abfrage öffnen. Spieler müssen dann klein/groß und ihren Pizzawunsch oder „Ich möchte nichts bestellen“ auswählen und speichern. Danach geht die App weiter. Die Admin-Übersicht trennt Bestellungen, Absagen und fehlende Antworten. Änderungen im Profil sind bis zum Schließen möglich. Standardmäßig ist die Funktion ausgeschaltet; bestehende Konten und Spielstände bleiben bei einem Update erhalten. Ein Abend-/Komplettreset löscht die Antworten und schaltet die Funktion aus. Es wird nichts automatisch an einen Lieferdienst gesendet.

[VPS-Neuinstallation](docs/INSTALLATION.md) · [Betrieb, Backups & Updates](docs/OPERATIONS.md) · [Architektur & Sicherheit](docs/ARCHITECTURE.md)

## Was die App kann

| Bereich | Funktionen |
| --- | --- |
| Anmeldung | Frei gewählter Name, Kennwort, vierstelliger Registrierungscode; Registrierung durch Admin öffnen/schließen. |
| Teilnahme | Präsentierende und Publikum; Titel und Beschreibung anderer Vorträge schon vor dem Abend lesen. |
| Geheimwörter | Drei zugeteilte Wörter für Vortragende, jederzeit im eigenen Profil abrufbar; gepflegter Wörterpool. |
| Präsentationen | PDF-Upload bis **40 MiB / 60 Seiten**, automatische Verarbeitung, Version ersetzen; Titel/Beschreibung und Uploads getrennt global sperrbar. Keine PPTX-Konvertierung. |
| Fernbedienung | Eigene Folien vor/zurück, frei wählbare Vortragsdauer von **1–15 Minuten**, Timer auf der Bühne. |
| Live-Bühne | Eine TV-URL folgt Moderatorwahl, Vortrag, Pausen und Siegerehrung automatisch. Zuschauer können Folien auch am Handy mit Querformat-Schaltfläche ansehen. |
| Zwischenfragen | Warteschlange, Annahme/Ablehnung durch Vortragende oder Admin, pausierter Vortragstimer und eigene Fragedauer. Kontingent und beide Sperrzeiten sind konfigurierbar. **Nur angenommene Fragen verbrauchen Kontingent.** |
| Zeichnen | Während einer angenommenen Frage im Querformat auf der aktuellen Folie zeichnen; sechs Farben, automatische Löschung beim Abschluss. Global mit Fragen abschaltbar. |
| Aufnahmen & Sounds | Spieler reservieren einen exklusiven Satz und nehmen ihn selbst auf; **1–30 Sekunden** einstellbar. Admin sieht fehlende Aufnahmen, Dauer und Vorschau und wählt den Zufallspool. |
| Lautstärkeausgleich | Bestehende und neue Sounds werden auf der Bühne und beim Admin-Probehören beim Abspielen angeglichen. Abschaltbar; Originaldateien bleiben unverändert. |
| Bewertung | Drei Kategorien mit **0–10 Punkten**, drei Worttipps pro Vortrag. Bis zur Auflösung bearbeitbar; keine Selbstbewertung. |
| Bingo | Persönliche zufällige 4×4-Karte, eigener Begriffspool; global ein-/ausschaltbar, bei Sperre auch aus der Navigation entfernt. |
| Moderatorwahl | Verpflichtende Abstimmung, keine Selbstwahl, Live-Balkendiagramm, Stichwahlen bei Gleichstand. Admin kann Kandidaten ausschließen und eine Runde vorzeitig auswerten. Kein Vortrag ohne gewählten Moderator. |
| Siegerehrung | Präsentations- und Wörterranking getrennt enthüllen: Platz 3, 2, 1. Gleichplatzierte teilen den Platz. |
| Urkunden | PDF-Download nach vollständiger Ergebnisfreigabe, mit Namen, Datum, beiden Platzierungen, Fragenstatistik und Dauern. Gewählter Moderator und manuell hinterlegter zweiter Name. |
| Verwaltung | Benutzerakten, Registrierungs-/Login-Zeit, Login-Zähler, Kennwortreset mit Pflichtwechsel, weitere technische Admins, Testabend sowie Abend-/Komplettreset im Web und per SSH. |

Das Design ist redaktionell: heller Papierhintergrund, rote Akzente, Serifenschrift und große Bedienelemente. Begriffe und Urkundenformulierungen sind für einen privaten satirischen Theorieabend gestaltet und projektspezifisch.

## In fünf Schritten zum Abend

1. **Einrichten:** Admin anlegen, Registrierungscode und Pools pflegen, Anmeldung öffnen.
2. **Vorbereiten:** Gäste registrieren sich, wählen Teilnahme, reservieren ihren Aufnahmesatz und nehmen einen Sound auf. Vortragende ergänzen Titel/Beschreibung und PDF.
3. **Wählen:** Moderatorwahl starten. Bei Gleichstand folgen Stichwahlen; anschließend kann der erste Vortrag beginnen.
4. **Präsentieren:** Admin aktiviert den Vortrag, Vortragende bedienen ihn am Handy. Publikum bewertet, rät Wörter, spielt Bingo und stellt Zwischenfragen.
5. **Enthüllen:** Abend schließen, beide Rankings schrittweise veröffentlichen, danach vollständige Ergebnisse/Wörter und Urkunden freigeben.

Admins sind technische Konten und spielen nicht mit. Wer beides machen möchte, legt ein getrenntes Spieler-Konto an und verwendet dafür beispielsweise einen zweiten Browser.

## Lokal ausprobieren

Voraussetzungen: Git und PHP mit **PDO SQLite, mbstring und Argon2id**. Die Entwicklung verwendet PHP 8.5; für Produktion zusätzlich die Versions-/Paketprüfung der [Installationsanleitung](docs/INSTALLATION.md) beachten. Im Repository liegen keine PHP-Binaries und keine persönlichen Daten.

```bash
git clone https://github.com/zoraschorsch1/mut-zum-aluhut.git
cd mut-zum-aluhut
```

Unter Windows mit PowerShell:

```powershell
./scripts/start.ps1
```

Unter Linux/macOS für die lokale Oberfläche:

```bash
mkdir -p storage/tmp storage/sessions
VSTA_LOCAL=1 php -d display_errors=0 -d expose_php=0 \
  -d zend.exception_ignore_args=1 -S 127.0.0.1:18770 -t public
```

**http://localhost:18770** öffnen und das erste Admin-Konto anlegen. Lokal über Loopback ist kein Einrichtungsschlüssel nötig. Es gibt keine vorgegebenen Admin-Kennwörter. Datenbank und Tabellen entstehen automatisch in `storage/`.

Der PHP-Entwicklungsserver ist ausschließlich für lokale Tests gedacht. Der produktive PDF-Worker benötigt Linux/systemd und wird nicht durch `start.ps1` gestartet. PDF-Verarbeitung und die vollständige Bühnenfunktion deshalb auf einer entsprechend eingerichteten Linux-Testinstanz testen. Für Mikrofonaufnahmen am Smartphone ist HTTPS erforderlich; `localhost` am PC ist eine Browser-Ausnahme, eine gewöhnliche LAN-HTTP-Adresse nicht.

## Auf einem VPS neu installieren

Die [Schritt-für-Schritt-Anleitung](docs/INSTALLATION.md) deckt Pakete, Dienstkonten, Dateirechte, private Konfiguration, Einrichtungsschlüssel, Nginx, PHP-FPM, Let's Encrypt samt Erneuerung, den isolierten PDF-Worker und die Abnahme ab.

Für den App-Betrieb braucht es keinen JavaScript-Build, keine externen Webdienste, keine npm-Pakete und keinen Composer-Schritt. Node.js wird nur für Tests verwendet. SQLite ist der dokumentierte und geprüfte Betriebsweg; die optionale MySQL-Konfiguration ist nicht Teil dieser Installationsanleitung.

## Wichtige Adressen

| Pfad | Zweck |
| --- | --- |
| `/` | Anmeldung, Spieleroberfläche und Admin-Menü |
| `/#buehne` | TV-/Beameransicht, folgt automatisch dem Abendstatus |
| `/docs` | Ausführliche Projektdokumentation, nur nach Anmeldung |
| `/presentation-upload` | Separate Uploadoberfläche für angemeldete Benutzer |
| `/certificate` | Eigene Urkunde nach Freigabe und Berechtigungsprüfung |

Die Bühne benötigt einen angemeldeten Admin. Einmal **„Sounds aktivieren“** anklicken, damit der Browser Audio abspielen darf. Neue Zustände kommen durch Polling, gewöhnlich alle fünf Sekunden, während Live-Vorträgen und auf der Bühne etwa alle zwei Sekunden. Es gibt keine WebSockets.

## Daten und Sicherheit

- Kennwörter: **Argon2id**, zufälliger Salt durch PHP, 64 MiB Speicher, drei Durchläufe, ein Thread. Neue Kennwörter: 8–128 Unicode-Zeichen mit Groß-/Kleinbuchstaben, Ziffer und Sonderzeichen; lokale Sperrliste häufiger Kennwörter.
- Sitzungen: HttpOnly-/SameSite-Cookies, Secure über HTTPS, Ablaufzeiten und serverseitiger Entzug.
- Schreibaktionen: CSRF-/Herkunftsprüfung, serverseitige Rollenprüfung, vorbereitete SQL-Abfragen und Versuchslimits.
- Ausgabe: HTML-Escaping, Content Security Policy und feste öffentliche Einstiegspunkte.
- Geheimwörter/Ergebnisse werden erst entsprechend dem Freigabestatus ausgeliefert; technische Admins haben weitergehende Berechtigungen.
- PDFs werden außerhalb des Webroots gespeichert und in einem separaten, begrenzten Prozess gerendert.
- Spieleraufnahmen liegen in der privaten Datenbank. Die Lautstärkeanpassung erzeugt ausschließlich einen Wiedergabefaktor im Browser und überschreibt keine Originale.

Das ist eine selbst betriebene Anwendung für einen kleinen Veranstaltungskreis, keine Sicherheitszertifizierung. Aktuelle System-/Parser-Patches, Backups und ein geprüftes Deployment bleiben nötig. Mehr dazu in [Architektur & Sicherheit](docs/ARCHITECTURE.md).

## Backups, Updates und Reset

**Vor Änderungen immer Datenbank, private Konfiguration und Präsentationsdateien sichern.** Ein Git-Checkout ersetzt kein Datenbackup. `deploy/vsta-backup.sh` sichert diese Bestandteile; die Audio-BLOBs sind in SQLite enthalten. Einrichtung und Wiederherstellung sind in [Betrieb und Updates](docs/OPERATIONS.md) beschrieben.

Beim Abendreset bleiben unter anderem Admin-Zugänge und gespeicherte Sounds erhalten. Der vollständige Reset löscht auch Konten und Sounds. Beide benötigen eine explizite Bestätigung und sind kein Installations- oder Updateschritt.

## Entwicklung und Tests

Node.js **22 oder neuer** sowie PHP mit den genannten Erweiterungen installieren. Es gibt keine npm-Abhängigkeiten für die API-Tests:

```bash
npm run check
node --test --test-concurrency=2 tests/*.test.mjs
```

`npm test` startet dieselben API-/Unit-Testdateien mit der Standardparallelität von Node. Die Tests legen isolierte Datenbanken unter `.runtime/` an. Sie verwenden niemals die produktive SQLite-Datei. PHP wird über `PHP_BINARY`, eine vorhandene lokale Windows-Runtime oder den `PATH` gefunden. Bei Angabe von `PHP_BINARY` müssen die Erweiterungen bereits in dessen PHP-Konfiguration aktiviert sein.

Zusätzlich liegen Browser-/PDF-/Workerprüfungen in `tests/`. Diese historischen Integrationsskripte benötigen ihre jeweiligen lokalen Werkzeuge; etliche Browserprüfungen referenzieren eine lokale Playwright-Installation unter `.runtime/browser-test/package` und einen Windows-Chrome-Pfad. Sie sind nicht Teil von `npm test` und nicht als plattformunabhängiger Ein-Klick-Lauf eingerichtet. Details: [Testumfang und Grenzen](docs/ARCHITECTURE.md#testumfang-und-grenzen).

## Projektstruktur

```text
app/                  PHP-Logik, Datenzugriff, geschützte Doku und PDF-Urkunden
  data/               Kennwort-Sperrliste und Herkunft/Lizenz
  vendor/             tFPDF und DejaVu-Fonts mit zugehörigen Lizenzen
public/               Einziges Webroot: Einstiegspunkte, JavaScript, CSS, Icon
scripts/              Lokaler Start, Preflight, SSH-Reset und PDF-Worker
deploy/               Nginx-/FPM-/systemd-Vorlagen und Backupskript
tests/                API-, Sicherheits-, Browser- und PDF-Tests
docs/                 Installation, Betrieb und Architektur
storage/              Private Laufzeitdaten; nur .gitkeep im Repository
config.example.php    Vorlage ohne echte Zugangsdaten
config.local.php      Eigene private Konfiguration; nicht im Repository
```

## Lizenzen und Beiträge

Die enthaltenen Fremdkomponenten behalten ihre jeweiligen Lizenzen: [tFPDF](app/vendor/tfpdf/LICENSE), [DejaVu](app/vendor/tfpdf/font/unifont/DejaVu_LICENSE.txt) und [SecLists](app/data/SecLists-LICENSE.txt). Für den eigenen Anwendungscode wurde bisher keine separate Open-Source-Lizenz festgelegt; ein öffentliches Repository allein erteilt keine pauschale Nutzungslizenz.

Bei Fehlerberichten Browser/Gerät, App-Version und reproduzierbare Schritte angeben. Keine Kennwörter, Einrichtungsschlüssel, privaten Aufnahmen oder Datenbankdateien veröffentlichen.
