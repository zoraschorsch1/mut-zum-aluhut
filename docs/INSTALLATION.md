# Neuinstallation auf einem VPS

Stand: **10.12.2026 · Anwendung 0.3.0**. Diese Anleitung richtet sich an einen **frischen Ubuntu-/Debian-VPS mit systemd**, Nginx und lokalem SQLite. Die Anwendung wird im Domain-Stamm betrieben, nicht in einem Unterverzeichnis. Die bestehenden Beispieldateien verwenden `/srv/vsta`; der PDF-Koordinator setzt diese Pfade voraus.

Die folgenden Befehle verändern einen Server. Auf einer bereits betriebenen Instanz stattdessen [Betrieb und Updates](OPERATIONS.md) lesen. Für die Beispiele `party.example.org` und `admin@example.org` durch die eigenen Werte ersetzen. Einen SSH-Zugang mit `sudo` voraussetzen und eine zweite funktionierende SSH-Sitzung offenhalten, wenn Firewall-/SSH-Einstellungen geändert werden.

## 1. Voraussetzungen

- Unterstützte Linux-Distribution mit aktuellen Sicherheitsupdates; getestete Produktionsarchitektur: Ubuntu, PHP 8.5, Nginx, SQLite, systemd.
- PHP CLI und FPM derselben Version, PDO SQLite, mbstring und Argon2id-Unterstützung.
- Python 3, Poppler (`pdfinfo`, `pdftoppm`), `systemd-run`, `setpriv`, `mount` und `mkfs.ext4` für den isolierten PDF-Worker.
- DNS-A-Record auf den VPS; einen AAAA-Record nur bei funktionierender IPv6-Erreichbarkeit setzen. Ports 80 und 443 erreichbar, SSH erhalten.
- Rund 1 GB RAM plus Swap ist die bisherige kleine Betriebsumgebung, keine Kapazitätsgarantie. Speicherplatz für PDFs, gerenderte Seiten und Backups einplanen; der Worker verarbeitet nacheinander.

Node.js wird nur für Entwicklung/Tests benötigt. Im Produktivbetrieb sind weder npm-Build noch Composer, Docker oder MySQL erforderlich. Die eingebundenen PHP-/Font-Bibliotheken liegen im Repository.

Als sudo-fähiger Benutzer:

```bash
sudo apt update
sudo apt install git nginx php-cli php-fpm php-sqlite3 php-mbstring \
  sqlite3 python3 poppler-utils e2fsprogs util-linux certbot ca-certificates
php -v
php -m
php -r 'var_export(in_array("argon2id", password_algos(), true)); echo PHP_EOL;'
```

Die Paketnamen folgen der Distribution; das [PHP-Handbuch](https://www.php.net/manual/en/install.unix.debian.php) beschreibt die Paketinstallation. CLI/FPM müssen dieselbe gewählte Version verwenden. Im Folgenden `8.5` bei Bedarf durch die tatsächlich installierte unterstützte Version ersetzen.

Der vorhandene Produktions-Preflight enthält eine datierte PHP-Sicherheitsbaseline in `scripts/php-security-baseline.php`. Sie kann auch einen neueren Distributions-Backport ablehnen. In diesem Fall die Herstellerinformationen prüfen und die Baseline fachlich aktualisieren; weder eine alte Paketrevision installieren noch den Check blind umgehen.

## 2. Code und Dienstkonten

Die Zielverzeichnisse müssen bei einer Neuinstallation frei sein:

```bash
sudo useradd --system --user-group --home-dir /srv/vsta --no-create-home --shell /usr/sbin/nologin vsta
sudo useradd --system --user-group --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin vsta-render
sudo git clone https://github.com/zoraschorsch1/mut-zum-aluhut.git /srv/vsta
sudo chown -R root:root /srv/vsta
sudo find /srv/vsta -type d -exec chmod 755 {} +
sudo find /srv/vsta -type f -exec chmod 644 {} +
sudo install -d -o vsta -g vsta -m 700 /srv/vsta/storage \
  /srv/vsta/storage/tmp /srv/vsta/storage/sessions /srv/vsta/storage/presentations
```

Code bleibt für den Dienstbenutzer schreibgeschützt. Ausschließlich `storage/` ist beschreibbar. Das Webroot wird später **nur `/srv/vsta/public`**. Das Projektverzeichnis selbst darf niemals öffentlich ausgeliefert werden.

## 3. Private Konfiguration

```bash
sudo install -o root -g vsta -m 640 /srv/vsta/config.example.php /srv/vsta/config.local.php
php -r 'echo bin2hex(random_bytes(32)), PHP_EOL;'
sudoedit /srv/vsta/config.local.php
```

Den zufällig erzeugten Einrichtungsschlüssel in einem Passwortmanager sichern und zwei Einträge aktivieren:

```php
'public_origin' => 'https://party.example.org',
'setup_token' => 'HIER_DEN_EIGENEN_ZUFAELLIGEN_SCHLUESSEL_EINTRAGEN',
```

Den Platzhalter nicht verwenden. `setup_token` schützt die erstmalige Admin-Einrichtung und die Neueinrichtung nach einem vollständigen Reset. Er ist weder das SSH-Kennwort noch der vierstellige Registrierungscode. Es gibt keine Standard-Admin-Zugangsdaten.

SQLite wird beim ersten App-Aufruf automatisch initialisiert. Keine Produktionsdaten importieren, um eine neue Instanz einzurichten. `config.local.php` und `storage/` werden nicht versioniert. Die Standard-Sitzungszeiten und Teilnehmergrenze stehen in `config.example.php`. `trusted_proxies` nur bei einem tatsächlich vorgeschalteten vertrauenswürdigen TLS-Proxy konfigurieren; normale Gäste-IP-Adressen gehören dort nicht hinein.

## 4. PHP-FPM

```bash
sudo install -m 644 /srv/vsta/deploy/php-fpm.conf.example /etc/php/8.5/fpm/pool.d/vsta.conf
sudo php-fpm8.5 -t
sudo systemctl enable --now php8.5-fpm
sudo systemctl reload php8.5-fpm
```

Der Pool verwendet den Benutzer `vsta` und `/run/php/vsta.sock`, maximal zwei Prozesse und 128 MiB PHP-Speicher pro Prozess. Der Nginx-Benutzer der Vorlage ist `www-data`. Bei anderen Distributionseinstellungen Socket-Besitzer und Nginx-Benutzer aufeinander abstimmen. Ein anderer vorhandener Pool darf denselben Socket nicht belegen.

`file_uploads=off` ist beabsichtigt: Uploads erfolgen authentifiziert als Rohdaten über `php://input`, nicht als multipart-Upload. Die Limits für PDFs sind **40 MiB und 60 Seiten**; PPT/PPTX-Konvertierung gehört nicht zur Anwendung.

## 5. HTTPS zunächst vorbereiten

Die endgültige Nginx-Konfiguration verweist auf Zertifikate, die zunächst ausgestellt werden müssen. Dafür eine minimale HTTP-Konfiguration anlegen. Auf einem **frischen** Server den standardmäßigen Nginx-Site-Link deaktivieren, falls er Port 80 als Default belegt; vorhandene fremde Sites nicht ersetzen.

```bash
sudo install -d -m 755 /var/lib/letsencrypt/.well-known/acme-challenge
sudoedit /etc/nginx/conf.d/vsta-bootstrap.conf
```

Inhalt:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name party.example.org;
    location ^~ /.well-known/acme-challenge/ {
        root /var/lib/letsencrypt;
        default_type text/plain;
        try_files $uri =404;
    }
    location / { return 503; }
}
```

```bash
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/lib/letsencrypt \
  -d party.example.org --email admin@example.org --agree-tos
```

Dieses Webroot-Verfahren stellt das Zertifikat aus, ohne die App-Nginx-Konfiguration automatisch umzubauen. Details: [Certbot Webroot](https://eff-certbot.readthedocs.io/en/stable/using.html#webroot).

## 6. Endgültige Nginx-Konfiguration

```bash
sudo install -m 644 /srv/vsta/deploy/nginx.conf.example /etc/nginx/conf.d/vsta.conf
sudoedit /etc/nginx/conf.d/vsta.conf
```

Alle Vorkommen von `party.example.org` ersetzen, inklusive Zertifikatspfade. Die Vorlage enthält Default-Server, die unbekannte Hosts ablehnen. Andere Default-Server auf denselben Ports müssen vorher auf Konflikte geprüft werden. `root /srv/vsta/public`, Socket und die feste Liste zulässiger Dateien beibehalten.

```bash
sudo mv /etc/nginx/conf.d/vsta-bootstrap.conf /etc/nginx/vsta-bootstrap.conf.disabled
sudo nginx -t
sudo systemctl reload nginx
```

Die Vorlage erlaubt nur die App-Einstiegspunkte und festen Assets. `/docs`, `/certificate` und `/presentation-upload` laufen über die Authentifizierung der Anwendung. Datenbank, Konfiguration, Git-Verzeichnis und hochgeladene Dokumente werden niemals direkt ausgeliefert.

Für die Erneuerung einen root-eigenen ausführbaren Hook `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx` anlegen:

```sh
#!/bin/sh
set -eu
/usr/sbin/nginx -t
/usr/bin/systemctl reload nginx
```

```bash
sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
sudo systemctl enable --now certbot.timer
sudo certbot renew --dry-run
sudo /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
```

Bei einer anders installierten Certbot-Variante deren Erneuerungsmechanismus prüfen, statt einen zweiten parallelen Timer einzurichten.

## 7. Isolierten PDF-Worker installieren

Der Webprozess führt keine Dokumentparser aus. Ein root-eigener Koordinator erstellt begrenzte systemd-Jobs für den separaten Benutzer `vsta-render`. Diese erhalten kein Netzwerk, keinen Zugriff auf App-Daten/Schlüssel und begrenzte Laufzeit, Speicher und Schreibkapazität. **Den Parser nicht direkt als root starten.**

```bash
sudo install -d -o root -g root -m 755 /srv-render
sudo install -o root -g root -m 644 /srv/vsta/scripts/render-presentation.py /srv-render/render-presentation.py
sudo install -d -o root -g root -m 755 /var/lib/vsta-render /var/lib/vsta-render/jobs
sudo install -d -o root -g vsta -m 750 /var/lib/vsta-render/results
sudo install -m 644 /srv/vsta/deploy/vsta-presentations.service /etc/systemd/system/vsta-presentations.service
sudo systemctl daemon-reload
sudo systemctl enable --now vsta-presentations
```

Der Koordinator benötigt Mount-/Loop-Geräte-Unterstützung für ein begrenztes temporäres Dateisystem. Ein eingeschränkter Container oder gewöhnlicher Shared-Webspace kann dafür ungeeignet sein. Ohne Worker können Konten/Bewertungen funktionieren, PDFs bleiben aber in der Verarbeitung hängen. Python benötigt keine pip-Pakete für den produktiven Worker; Poppler und Systemwerkzeuge werden aus der Distribution installiert.

## 8. Einrichtung und Abnahme

```bash
sudo -u vsta php /srv/vsta/scripts/check-production.php
sudo nginx -t
sudo php-fpm8.5 -t
sudo systemctl is-active nginx php8.5-fpm vsta-presentations
```

Dann `https://party.example.org` öffnen, den privaten Einrichtungsschlüssel eingeben und das erste technische Admin-Konto anlegen. Im Admin-Menü Registrierungscode festlegen, Begriffe/Sätze pflegen und Registrierung öffnen. Admins spielen nicht mit; zum Spielen ein separates Gastkonto anlegen.

Vor Einladungen auf der **neuen Instanz** prüfen:

1. Registrierung, Login und Kennwortwechsel mit einem eigenen Testkonto.
2. PDF hochladen und abwarten, bis die Verarbeitung abgeschlossen ist. PDF-Grenzen, Titel und Beschreibung prüfen.
3. Mikrofonaufnahme und gespeichertes Probehören auf den tatsächlich verwendeten Handys testen; HTTPS und erteilte Mikrofonfreigabe sind nötig.
4. Moderatorwahl abschließen, Vortrag starten, `/#buehne` öffnen und Sounds per Klick aktivieren. Foliensteuerung, Zwischenfragen, Timer und Lautstärke prüfen.
5. Siegerehrung und Urkunden ausprobieren. Einen Backup-/Wiederherstellungstest auf einer getrennten Instanz durchführen.

Der Preflight ist ein begrenzter Konfigurationscheck, keine Garantie für Sicherheit oder Belastbarkeit. Betriebssystem-/Parser-Updates, Logs, Speicherplatz, HTTPS-Erneuerung und Backups gehören zum laufenden Betrieb. Siehe [Betrieb und Updates](OPERATIONS.md).

## Fehler finden

| Symptom | Zuerst prüfen |
| --- | --- |
| 502 Bad Gateway | PHP-FPM läuft, `/run/php/vsta.sock` existiert, Nginx darf ihn öffnen. |
| Setup verweigert | `public_origin`, Domain/HTTPS und eigener zufälliger `setup_token`. |
| Upload bleibt in Verarbeitung | `systemctl status vsta-presentations`, `journalctl -u vsta-presentations`, Poppler, Mount-Fähigkeit und Speicherplatz. |
| Mikrofon fehlt | HTTPS, Browserberechtigung, Safari/Chrome direkt öffnen. |
| Bühne stumm | „Sounds aktivieren“, aktivierte Pool-Einträge, Lautstärkeregler und Browser-/TV-Lautstärke. |
| Preflight scheitert | Den konkret benannten Check beheben; private Verzeichnisse/Dateirechte und datierte PHP-Baseline prüfen. |

Keine Kennwörter, Einrichtungsschlüssel, Datenbanken oder Aufnahmen in öffentliche Issues kopieren.
