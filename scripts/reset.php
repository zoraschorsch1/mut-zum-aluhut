<?php
// SSH recovery only. Never place this script inside the public document root.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
ini_set('display_errors', '0');
ini_set('zend.exception_ignore_args', '1');

$mode = $argv[1] ?? '';
if (count($argv) === 2 && in_array($mode, ['--help', '-h'], true)) {
    fwrite(STDOUT, "Aufruf: php scripts/reset.php evening|all\nBestätigung über die Standardeingabe erforderlich. Kein Web-Kennwort nötig.\n");
    exit(0);
}
if (count($argv) !== 2 || !in_array($mode, ['evening', 'all'], true)) {
    fwrite(STDERR, "Aufruf: php scripts/reset.php evening|all (oder --help)\n");
    exit(2);
}
try {
    require dirname(__DIR__) . '/app/config.php';
    if (PHP_OS_FAMILY === 'Linux' && function_exists('posix_geteuid') && posix_geteuid() === 0) {
        throw new RuntimeException('Bitte als App-Dienstbenutzer ausführen, z. B. sudo -u vsta php scripts/reset.php ' . $mode);
    }
    if (!str_starts_with($config['dsn'], 'sqlite:')) throw new RuntimeException('Dieser SSH-Reset unterstützt die vorgesehene SQLite-Installation.');
    $database = substr($config['dsn'], 7);
    if (!is_file($database) || is_link($database) || !is_writable($database) || !is_writable(dirname($database))) {
        throw new RuntimeException('Keine vorhandene beschreibbare SQLite-Datenbank gefunden. Konfiguration und Dienstbenutzer prüfen.');
    }
    if ($mode === 'all' && $config['public_origin'] !== '' && (strlen($config['setup_token']) < 32 || preg_match('/YOUR_|EIN_LANGER|CHANGEME/i', $config['setup_token']))) {
        throw new RuntimeException('Vor dem Komplett-Reset einen privaten zufälligen setup_token konfigurieren; er schützt die Neueinrichtung.');
    }
    $confirmation = $mode === 'all' ? 'ALLES LÖSCHEN' : 'ABEND ZURÜCKSETZEN';
    fwrite(STDOUT, "Ziel: " . realpath($database) . "\n");
    fwrite(STDOUT, $mode === 'all'
        ? "Löscht alle Konten inklusive Admin, Registrierungscode, Abenddaten und Soundbibliothek.\n"
        : "Löscht Gäste und Abenddaten. Admin-Kennwörter, Registrierungscode und Soundbibliothek bleiben erhalten.\n");
    fwrite(STDOUT, "Begriffslisten werden auf Demo-Listen zurückgesetzt. Alle Anmeldungen werden ungültig, Versuchssperren aufgehoben.\nPrivate Serverkonfiguration und Backups bleiben erhalten. Dieser Vorgang ist endgültig.\nZur Bestätigung exakt '$confirmation' eingeben: ");
    $answer = fgets(STDIN, 256);
    if ($answer === false || rtrim($answer, "\r\n") !== $confirmation) {
        fwrite(STDERR, "Abgebrochen. Keine Daten geändert.\n");
        exit(2);
    }
    require dirname(__DIR__) . '/app/bootstrap.php';
    $db->beginTransaction();
    query('UPDATE event SET id=id WHERE id=1');
    reset_evening($mode === 'all');
    // Unlike the web reset, SSH recovery explicitly revokes admin sessions too.
    query('UPDATE user_accounts SET credential_version=credential_version+1');
    // Only trusted SSH operators can clear abuse counters, never a web request.
    query('DELETE FROM attempts WHERE bucket <> ?', ['__lock']);
    $generation = (int)current_event()['generation'];
    $db->commit();
    audit_admin_action('cli-reset-' . $mode, null, $generation);
    fwrite(STDOUT, "\nReset abgeschlossen. Registrierung geschlossen; alle bisherigen Sitzungen sind ungültig.\n");
    fwrite(STDOUT, $mode === 'all'
        ? "Website öffnen und einen neuen Admin einrichten. Öffentlich ist der private Einrichtungsschlüssel erforderlich.\n"
        : "Mit dem bestehenden Admin-Kennwort neu anmelden.\n");
    exit(0);
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    // Print only our fixed validation messages, not SQL, configuration or traces.
    fwrite(STDERR, get_class($error) === RuntimeException::class ? $error->getMessage() . "\n" : "Reset fehlgeschlagen. Konfiguration, Dateirechte und Datenbank prüfen.\n");
    exit(1);
}
