<?php
require dirname(__DIR__) . '/app/http.php';
if (parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) === '/certificate') {
    require dirname(__DIR__) . '/app/certificate_download.php';
    exit;
}
if (parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) === '/presentation-upload') {
    require dirname(__DIR__) . '/app/upload_page.php';
    exit;
}
if (in_array(parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH), ['/docs', '/docs/'], true)) {
    require dirname(__DIR__) . '/app/docs.php';
    exit;
}
?><!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#faf9f5">
  <meta name="description" content="Mut zum Aluhut – euer Begleiter für den Verschwörungstheorie-Abend: geheime Wörter, Bewertungen und Bingo.">
  <title>Mut zum Aluhut · Theorieabend</title>
  <meta name="voice-recorder-src" content="./voice-recorder.js?v=<?= substr(hash_file('sha256', __DIR__ . '/voice-recorder.js'), 0, 16) ?>">
  <link rel="icon" href="icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="style.css?v=<?= substr(hash_file('sha256', __DIR__ . '/style.css'), 0, 16) ?>">
  <script src="app.js?v=<?= substr(hash_file('sha256', __DIR__ . '/app.js'), 0, 16) ?>" type="module"></script>
</head>
<body>
  <div id="app"><main class="shell"><p class="eyebrow">MUT ZUM ALUHUT</p><h1>Die Akte wird geöffnet …</h1><p>Ein kurzer Moment.</p></main></div>
  <div id="toast" role="status" aria-live="polite"></div>
  <dialog id="modal"></dialog>
</body>
</html>
