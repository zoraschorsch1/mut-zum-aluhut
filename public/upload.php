<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
$directory = null;
try {
    require dirname(__DIR__) . '/app/http.php';
    require dirname(__DIR__) . '/app/bootstrap.php';
    if (($_SERVER['HTTP_X_UPLOAD_KIND'] ?? '') === 'player-recording') { handle_player_recording_upload(); exit; }
    if (($_SERVER['HTTP_X_UPLOAD_KIND'] ?? '') === 'question-sound') { handle_question_sound_upload(); exit; }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'Bitte verwende den Upload in deinem Profil.');
    $user = require_user();
    require_election_clear($user);
    if ($user['is_admin']) fail(403, 'Präsentationen gehören zu Gastkonten.');
    if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site' || (!local_development() && isset($_SERVER['HTTP_ORIGIN']) && $_SERVER['HTTP_ORIGIN'] !== rtrim($config['public_origin'], '/'))) fail(403, 'Diese Herkunft ist nicht erlaubt.');
    if (!hash_equals($_SESSION['csrf'], $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')) fail(403, 'Die Sitzung ist veraltet. Bitte lade die Seite neu.');
    if (($_SERVER['CONTENT_TYPE'] ?? '') !== 'application/octet-stream') fail(415, 'Bitte verwende den Datei-Upload.');
    $format = $_SERVER['HTTP_X_FILE_TYPE'] ?? '';
    if ($format !== 'pdf') fail(422, 'Erlaubt sind ausschließlich PDF-Dateien. PowerPoint-Dateien werden nicht unterstützt.');
    $bytes = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($bytes < 5 || $bytes > PRESENTATION_MAX_BYTES) fail(413, 'Eine Präsentation darf höchstens 40 MiB groß sein.');
    limit_requests([[rate_bucket('uploads-user', $user['id']), 3, 600], [rate_bucket('uploads-global', 'global'), 20, 600]]);
    // A write lock makes reset, profile changes, quota reservation and replacement atomic.
    $db->beginTransaction();
    query('UPDATE event SET id=id WHERE id=1');
    $user = require_user();
    require_election_clear($user);
    $profile = presentation_profile($user['id']);
    $event = current_event();
    if (!presentation_access_open('uploads')) fail(409, 'Der Admin hat Datei-Uploads gesperrt.');
    if (!$profile['is_presenter'] || $event['revealed']) fail(409, 'Uploads sind nur für Vortragende vor der Auflösung möglich.');
    if ($event['current_id'] === $user['id']) fail(409, 'Dein Vortrag läuft gerade. Bitte lass den Admin ihn vor dem Dateiaustausch pausieren.');
    if (in_array($profile['status'], ['queued', 'processing'], true)) fail(409, 'Deine letzte Datei wird noch aufbereitet.');
    if ((int)query('SELECT COALESCE(SUM(bytes),0) FROM presentation_uploads')->fetchColumn() + $bytes > PRESENTATION_STORAGE_LIMIT || disk_free_space($storage) < 536870912) fail(507, 'Der Speicher für Präsentationen ist gerade voll. Bitte wende dich an den Admin.');
    $id = bin2hex(random_bytes(16));
    $directory = presentation_path($id);
    if (!is_dir(dirname($directory))) mkdir(dirname($directory), 0700, true);
    mkdir($directory, 0700);
    $source = fopen('php://input', 'rb');
    $target = fopen($directory . '/source.' . $format, 'xb');
    $copied = stream_copy_to_stream($source, $target, PRESENTATION_MAX_BYTES + 1);
    fclose($source); fclose($target);
    $magic = file_get_contents($directory . '/source.' . $format, false, null, 0, 5);
    if ($copied !== $bytes || !str_starts_with($magic, '%PDF-')) {
        presentation_remove_directory($directory); $directory = null;
        fail(422, 'Die Datei ist keine gültige PDF-Datei.');
    }
    query('DELETE FROM presentation_uploads WHERE user_id=?', [$user['id']]);
    query('INSERT INTO presentation_uploads (id,user_id,format,status,bytes,error,created_at) VALUES (?,?,?,?,?,?,?)', [$id, $user['id'], $format, 'queued', $bytes, '', time()]);
    query('UPDATE presentation_profiles SET upload_id=? WHERE user_id=?', [$id, $user['id']]);
    $db->commit(); $directory = null;
    echo encode(public_state());
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    if ($directory) presentation_remove_directory($directory);
    error_log('VSTA upload ' . get_class($error));
    http_response_code(500);
    echo '{"error":"Die Datei konnte nicht gespeichert werden."}';
}
