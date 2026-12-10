<?php
// Read-only deployment preflight. Run as the actual pool user: sudo -u vsta php ...
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
ini_set('display_errors', '0');
ini_set('zend.exception_ignore_args', '1');
$checks = [];
function check(string $name, bool $ok): void { global $checks; $checks[] = ['check' => $name, 'ok' => $ok]; }
try {
    require dirname(__DIR__) . '/app/config.php';
    require __DIR__ . '/php-security-baseline.php';
    $base = realpath(dirname(__DIR__));
    $webroot = realpath($base . '/public');
    $private = realpath($storage);
    $configPath = realpath($configFile);
    $outsideWebroot = static fn(string $path): bool => $path !== $webroot && !str_starts_with($path, $webroot . DIRECTORY_SEPARATOR);
    check('Linux target (local Windows development is not production)', PHP_OS_FAMILY === 'Linux');
    $os = is_file('/etc/os-release') ? parse_ini_file('/etc/os-release', false, INI_SCANNER_RAW) : [];
    $packages = [];
    if (PHP_OS_FAMILY === 'Linux' && is_readable('/var/lib/dpkg/status')) {
        foreach (preg_split('/\n\s*\n/', file_get_contents('/var/lib/dpkg/status')) as $entry) {
            if (preg_match('/^Status: install ok installed$/m', $entry) && preg_match('/^Package: (\S+)$/m', $entry, $name)
                && preg_match('/^Version: (\S+)$/m', $entry, $version)) $packages[$name[1]] = $version[1];
        }
    }
    check('PHP security baseline of 2026-11-29 (also verify current vendor updates)', php_security_baseline(PHP_VERSION, $os ?: [], $packages, realpath(PHP_BINARY)));
    check('Argon2id, mbstring and PDO SQLite available', in_array('argon2id', password_algos(), true) && extension_loaded('mbstring') && extension_loaded('pdo_sqlite'));
    check('Public HTTPS origin configured', $config['public_origin'] !== '');
    check('Private setup token configured (randomness must be ensured when generating it)', is_string($config['setup_token']) && strlen($config['setup_token']) >= 32 && !preg_match('/YOUR_|EIN_LANGER|CHANGEME/i', $config['setup_token']));
    check('SQLite deployment selected (MySQL is outside the reviewed deployment)', str_starts_with($config['dsn'], 'sqlite:'));
    check('Private configuration outside webroot', $configPath !== false && $outsideWebroot($configPath));
    check('Storage outside webroot and writable', $private !== false && $outsideWebroot($private) && is_writable($private));
    $databasePath = substr($config['dsn'], 7);
    $databaseParent = realpath(dirname($databasePath));
    check('SQLite database contained in private storage', $private !== false && $databaseParent === $private && !is_link($databasePath));
    $codeReadOnly = !is_writable($base) && $configPath && !is_writable($configPath);
    foreach (['app', 'public', 'scripts'] as $folder) {
        $codeReadOnly = $codeReadOnly && !is_writable($base . '/' . $folder);
        $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($base . '/' . $folder, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::SELF_FIRST);
        foreach ($iterator as $entry) $codeReadOnly = $codeReadOnly && !$entry->isLink() && !$entry->isWritable();
    }
    check('Service user cannot overwrite code/configuration (do not run preflight as root)', (bool)$codeReadOnly);
    $publicFiles = array_values(array_diff(scandir($webroot), ['.', '..']));
    sort($publicFiles);
    check('Public directory contains only the reviewed assets and entrypoints', $publicFiles === ['.htaccess', 'api.php', 'app.js', 'icon.svg', 'index.php', 'slide.php', 'style.css', 'upload-page.css', 'upload-page.js', 'upload.php', 'voice-recorder.js']);
    check('Storage readable only by its owner', PHP_OS_FAMILY === 'Linux' && $private && (fileperms($private) & 0077) === 0);
    check('Private sessions and temporary directory exist and are writable', is_dir($storage . '/sessions') && is_writable($storage . '/sessions') && is_dir($storage . '/tmp') && is_writable($storage . '/tmp'));
} catch (Throwable $error) {
    check('Configuration and filesystem inspection completed without error', false);
}
$ok = !in_array(false, array_column($checks, 'ok'), true);
if (in_array('--json', $argv, true)) echo json_encode(['ok' => $ok, 'checks' => $checks], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . PHP_EOL;
else {
    foreach ($checks as $item) echo ($item['ok'] ? 'PASS ' : 'FAIL ') . $item['check'] . PHP_EOL;
    echo "Additional mandatory checks: nginx -t, php-fpm -t, real TLS/cookies, firewall, OS updates, backup restore and target load test.\n";
}
exit($ok ? 0 : 1);
