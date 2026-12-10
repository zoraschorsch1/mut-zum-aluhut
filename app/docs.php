<?php
declare(strict_types=1);

// Served only through the index entrypoint, after transport and host validation.
header('Content-Type: text/html; charset=utf-8');
header('Vary: Cookie');
$docsStatus = 200;
$docsMessage = '';
if (!in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) {
    header('Allow: GET, HEAD');
    $docsStatus = 405;
    $docsMessage = 'Die Dokumentation kann nur lesend geöffnet werden.';
} else {
    try {
        require_once __DIR__ . '/bootstrap.php';
        $docsUser = current_user();
        if (!$docsUser) {
            $docsStatus = 401;
            $docsMessage = 'Bitte melde dich in der App an, um die Projektdokumentation zu lesen.';
        } elseif (!empty($docsUser['must_change_password'])) {
            $docsStatus = 403;
            $docsMessage = 'Bitte ändere zuerst dein vorläufiges Kennwort in der App.';
        } else {
            record_presence(true);
            touch_session();
        }
    } catch (Throwable $error) {
        error_log('VSTA docs ' . get_class($error));
        $docsStatus = 503;
        $docsMessage = 'Die Dokumentation ist gerade nicht verfügbar. Bitte versuche es erneut.';
    }
}
// session_start() sets its own cache headers; apply the page policy afterwards.
header('Cache-Control: private, no-store, max-age=0');
http_response_code($docsStatus);
if ($_SERVER['REQUEST_METHOD'] === 'HEAD') return;
?><!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <meta name="theme-color" content="#faf9f5">
  <title>Doku für Nerds · Mut zum Aluhut</title>
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/style.css?v=<?= substr(hash_file('sha256', dirname(__DIR__) . '/public/style.css'), 0, 16) ?>">
</head>
<body class="docs-page">
<a class="docs-skip" href="#docs-main">Zum Inhalt</a>
<header class="docs-header"><a class="docs-brand" href="/">Mut zum Aluhut <span>PROJEKTDOKUMENTATION</span></a><a class="docs-back" href="/">Zur App ↗</a></header>
<?php if ($docsStatus !== 200): ?>
<main id="docs-main" class="docs-denied"><p class="eyebrow">NUR FÜR EINGEWEIHTE</p><h1><?= $docsStatus === 401 ? 'Erst anmelden, dann nachlesen.' : 'Noch kein Zugriff.' ?></h1><p><?= htmlspecialchars($docsMessage, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') ?></p><a class="docs-back" href="/">Zur Anmeldung und zur App →</a></main>
<?php else: ?>
<?php define('VSTA_DOCS_AUTHORIZED', true); require __DIR__ . '/docs-content.php'; ?>
<?php endif; ?>
</body>
</html>
