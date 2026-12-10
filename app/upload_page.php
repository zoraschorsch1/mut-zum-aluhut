<?php
declare(strict_types=1);
header('Content-Type: text/html; charset=utf-8');
header('Vary: Cookie');
$uploadPageStatus = 200;
$uploadPageMessage = '';
if (!in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) {
    header('Allow: GET, HEAD');
    $uploadPageStatus = 405;
    $uploadPageMessage = 'Bitte öffne diese Seite über den Link in deinem Profil.';
} else {
    try {
        require_once __DIR__ . '/bootstrap.php';
        $uploadPageUser = current_user();
        if (!$uploadPageUser) {
            $uploadPageStatus = 401;
            $uploadPageMessage = 'Bitte melde dich zuerst in der App an.';
        } elseif (!$uploadPageUser['is_admin'] && election_active()) {
            $uploadPageStatus = 409;
            $uploadPageMessage = 'Zuerst wird der Moderator gewählt. Bitte stimme in der App ab.';
        } elseif (!empty($uploadPageUser['must_change_password'])) {
            $uploadPageStatus = 403;
            $uploadPageMessage = 'Bitte ändere zuerst dein vorläufiges Kennwort.';
        } elseif ($uploadPageUser['is_admin']) {
            $uploadPageStatus = 403;
            $uploadPageMessage = 'Für deinen eigenen Vortrag brauchst du einen Gastzugang.';
        } else {
            $uploadPageProfile = presentation_profile($uploadPageUser['id']);
            if (!$uploadPageProfile['is_presenter']) {
                $uploadPageStatus = 403;
                $uploadPageMessage = 'Wähle zuerst in deinem Profil aus, dass du einen Vortrag hältst.';
            } elseif (!presentation_access_open('uploads')) {
                $uploadPageStatus = 409;
                $uploadPageMessage = 'Der Admin hat Datei-Uploads gesperrt.';
            } elseif (current_event()['revealed']) {
                $uploadPageStatus = 409;
                $uploadPageMessage = 'Nach der Auflösung ist kein Upload mehr möglich.';
            } elseif (current_event()['current_id'] === $uploadPageUser['id']) {
                $uploadPageStatus = 409;
                $uploadPageMessage = 'Dein Vortrag läuft gerade. Bitte lass den Admin ihn vor dem Dateiaustausch pausieren.';
            } elseif (in_array($uploadPageProfile['status'], ['queued','processing'], true)) {
                $uploadPageStatus = 409;
                $uploadPageMessage = 'Deine Datei wird bereits aufbereitet. Den Fortschritt siehst du in deinem Profil.';
            } else {
                record_presence(true);
                touch_session();
            }
        }
    } catch (Throwable $error) {
        error_log('VSTA upload page ' . get_class($error));
        $uploadPageStatus = 503;
        $uploadPageMessage = 'Die Uploadseite ist gerade nicht verfügbar. Bitte versuche es erneut.';
    }
}
header('Cache-Control: private, no-store, max-age=0');
http_response_code($uploadPageStatus);
if ($_SERVER['REQUEST_METHOD'] === 'HEAD') return;
?><!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <title>Präsentation hochladen · Mut zum Aluhut</title>
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/upload-page.css?v=<?= substr(hash_file('sha256', dirname(__DIR__) . '/public/upload-page.css'), 0, 16) ?>">
  <?php if ($uploadPageStatus === 200): ?>
  <script src="/upload-page.js?v=<?= substr(hash_file('sha256', dirname(__DIR__) . '/public/upload-page.js'), 0, 16) ?>" defer></script>
  <?php endif; ?>
</head>
<body>
<main>
  <a href="/" class="brand">Mut zum Aluhut</a>
  <h1>Präsentation hochladen</h1>
  <?php if ($uploadPageStatus !== 200): ?>
  <p role="alert"><?= htmlspecialchars($uploadPageMessage, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') ?></p>
  <?php else: ?>
  <p>Wähle eine PDF: Der Upload startet automatisch und ersetzt die vorhandene Präsentation. Erlaubt sind ausschließlich PDF-Dateien mit höchstens 40 MiB (41.943.040 Bytes) und 60 Seiten. PowerPoint-Dateien werden nicht unterstützt.</p>
  <form id="native-upload-form" method="post" action="/upload.php">
    <input type="hidden" name="csrf" value="<?= htmlspecialchars($_SESSION['csrf'], ENT_QUOTES, 'UTF-8') ?>">
    <label for="native-deck">Datei auswählen</label>
    <!-- Deliberately visible, directly in the HTML and inside its form.
         No click handler, programmatic activation, capture or DOM replacement. -->
    <input id="native-deck" name="deck" type="file" accept=".pdf,application/pdf" aria-describedby="file-help">
    <p id="file-help">Auf dem iPhone gegebenenfalls „Datei auswählen“ / „Durchsuchen“ und danach die Datei in „Dateien“ wählen.</p>
    <button type="submit" disabled hidden>Upload erneut versuchen</button>
    <p id="upload-feedback" role="status" aria-live="polite">Noch keine Datei ausgewählt.</p>
  </form>
  <noscript><p>Die Dateiauswahl funktioniert ohne JavaScript. Für das Hochladen aktiviere bitte JavaScript.</p></noscript>
  <?php endif; ?>
  <a href="/" class="back">Zurück zur App</a>
</main>
</body>
</html>
