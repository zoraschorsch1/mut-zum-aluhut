# Betrieb, Updates und Wiederherstellung

Stand: **10.12.2026 · Anwendung 0.4.0**. Die Beispiele setzen `/srv/vsta` und Benutzer `vsta` voraus.

## Backups

SQLite enthält Konten, Kennworthashes, Bewertungen, Spielzustände und Audio-BLOBs. Präsentationsdateien liegen zusätzlich unter `storage/presentations/`. `config.local.php` enthält den Einrichtungsschlüssel. Alle drei Bestandteile zusammen sichern.

```bash
sudo install -o root -g root -m 750 /srv/vsta/deploy/vsta-backup.sh /usr/local/sbin/vsta-backup
sudo /usr/local/sbin/vsta-backup
```

Das Skript verwendet SQLite `.backup` und prüft die Integrität. Es pausiert den PDF-Koordinator, damit die zum Snapshot gehörenden Uploads nicht entfernt werden. Das nur für root lesbare Archiv unter `/var/backups/vsta/` enthält `config.local.php`, `vsta.sqlite` und die referenzierten Präsentationsverzeichnisse. Ein zweiter Lauf am selben Tag ersetzt das Tagesarchiv; Archive älter als sieben Tage werden gelöscht. Für längere Aufbewahrung eine eigene externe Sicherungsstrategie verwenden.

Beispiel für `/etc/cron.d/vsta-backup`:

```cron
17 3 * * * root /usr/local/sbin/vsta-backup
```

Ein Backup außerhalb des VPS verschlüsselt aufbewahren. Wiederherstellung auf einer getrennten Instanz erproben. Auf einer Neuinstallation zuerst die App aufrufen, damit die Datenbanktabellen existieren.

## Wiederherstellung

1. Zielinstanz von normalen Zugriffen trennen, PHP-FPM und PDF-Koordinator stoppen.
2. Vorhandene Zieldaten separat sichern. Archiv zuerst in ein **privates, leeres Zwischenverzeichnis** entpacken und Inhalt/Version kontrollieren.
3. Die gesicherte `vsta.sqlite` nach `storage/vsta.sqlite`, `presentations/` nach `storage/presentations/` und die Konfiguration an den privaten Ort zurückspielen. Alte SQLite-WAL-/SHM-Dateien der ersetzten Datenbank dürfen nicht mit dem Snapshot vermischt werden.
4. Eigentümer/Rechte wiederherstellen: `storage/` samt Inhalten nur für `vsta`, `config.local.php` root:vsta mit 0640, Anwendungscode schreibgeschützt.
5. Alte Sessions nicht übernehmen; auf dem Wiederherstellungsziel leere private `storage/sessions` und `storage/tmp` verwenden.
6. SQLite-Integrität prüfen, Preflight ausführen, Dienste starten und Anmeldung, Audio, PDF und Spielzustand prüfen. Zunächst kein öffentliches Test-Reset ausführen.

Eine Wiederherstellung verwirft alle Änderungen seit dem gesicherten Zeitpunkt. Der Einrichtungsschlüssel im Backup bleibt vertraulich.

## Anwendung aktualisieren

Git aktualisiert **nur den Code**, niemals `storage/` oder `config.local.php`. Nicht mit `git clean -xfd`, Verzeichnis-Neuanlage oder einem pauschalen Kopieren mit Löschoption über eine Live-Instanz gehen.

1. Release/Commit auswählen, Änderungen und Tests in einer getrennten Installation prüfen. Aktuellen Commit und lokale Anpassungen dokumentieren.
2. Datenbackup und Kopie des bisherigen Codes sichern. Bei Migrationen den zugehörigen Wiederherstellungsplan beachten.
3. Eine kurze Wartungspause vorsehen: PHP-FPM und Worker stoppen, sodass keine Schreibaktionen laufen und HTML/JavaScript-Versionen nicht gemischt werden.
4. Im root-eigenen Checkout nur ein geprüftes Fast-Forward-Update ausführen, beispielsweise `sudo git -C /srv/vsta pull --ff-only`. Bei Konflikten stoppen und Änderungen prüfen; keinen Force-Reset auf private Anpassungen anwenden.
5. Wenn `scripts/render-presentation.py` geändert wurde, die root-eigene Kopie unter `/srv-render/render-presentation.py` ebenfalls aktualisieren. Geänderte FPM-/Nginx-/systemd-Vorlagen bewusst übernehmen; sie werden nicht automatisch installiert.
6. PHP-Syntax, `nginx -t`, `php-fpm8.5 -t` und `sudo -u vsta php /srv/vsta/scripts/check-production.php` prüfen. Dateirechte kontrollieren, Dienste wieder starten.
7. Versionsanzeige, HTTPS, Anmeldung, private Routen und neue Funktionen prüfen. Bereits geöffnete Bühnenansichten neu laden.

Ein Code-Rollback stellt den vorherigen **Code** wieder her. Nicht automatisch eine ältere Datenbank zurückspielen: Das würde neuere Benutzeraktionen verlieren. Ob älterer Code mit dem aktuellen Schema zusammenpasst, muss pro Release geprüft werden. Der Lautstärkeausgleich in 0.3.0 benötigt keine Datenmigration und kein Neuspeichern von Aufnahmen.

## Reset über SSH

Dies sind **destruktive Wartungsfunktionen**, keine Updatebefehle. Vorher sichern. Ausführung als Dienstbenutzer:

```bash
sudo -u vsta php /srv/vsta/scripts/reset.php evening
sudo -u vsta php /srv/vsta/scripts/reset.php all
```

Nur den gewünschten Befehl ausführen. Die jeweilige Bestätigung wird interaktiv verlangt. `evening` entfernt Gäste/Abenddaten, behält Admin-Konten, Registrierungscode und Soundbibliothek. `all` entfernt auch alle Konten und Sounds. Private Konfiguration und Backups bleiben erhalten. Nach `all` benötigt die Web-Neueinrichtung den weiterhin gültigen Einrichtungsschlüssel. Der SSH-Reset entzieht allen bisherigen Sitzungen den Zugriff.

## Laufender Betrieb

- System-, PHP-, Nginx- und Poppler-Sicherheitsupdates einspielen; erforderliche Neustarts planen.
- Zertifikatserneuerung und Backupjobs überwachen, freien Speicher und RAM/Swap prüfen.
- App- und Proxy-Limits mit einem realistischen Lasttest prüfen; mehr Gäste im Admin-Menü bedeuten nicht automatisch mehr Serverkapazität.
- `journalctl -u vsta-presentations` für Workerfehler, Nginx-/FPM-Logs für HTTP-/PHP-Probleme verwenden. Keine sensiblen Inhalte in öffentliche Tickets kopieren.
- Technische Admins können alle Adminfunktionen bedienen. SSH-Zugang getrennt halten, weil er die letzte Wiederherstellungsmöglichkeit ist.

Ein Push auf GitHub aktualisiert eine produktive Instanz nicht automatisch.

## Update auf 0.4.0

Die Pizza-Funktion ergänzt ausschließlich die neue Tabelle `pizza_orders`; vorhandene Tabelleninhalte werden nicht migriert oder gelöscht. Ohne `settings.pizza_enabled=1` bleibt sie ausgeschaltet. Beim ersten Update ist kein Reset erforderlich. Bestehende Konten, Wörter, Spielstände, Audio-BLOBs und Präsentationsdateien beibehalten. Vorher sichern und die Übernahme prüfen.
