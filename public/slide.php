<?php
declare(strict_types=1);
try {
    require dirname(__DIR__) . '/app/http.php';
    require dirname(__DIR__) . '/app/bootstrap.php';
    if (!in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) fail(405, 'Diese Anfrage ist nicht erlaubt.');
    $user = require_user();
    require_election_clear($user);
    $id = $_GET['upload'] ?? null;
    $page = $_GET['page'] ?? null;
    if (!is_string($id) || !preg_match('/\A[a-f0-9]{32}\z/', $id) || !is_string($page) || !preg_match('/\A[1-9][0-9]?\z/', $page)) fail(404, 'Folie nicht gefunden.');
    $upload = query("SELECT * FROM presentation_uploads WHERE id=? AND status='ready'", [$id])->fetch();
    if (!$upload || (int)$page > (int)$upload['pages']) fail(404, 'Folie nicht gefunden.');
    $live = presentation_live();
    $owner = $upload['user_id'] === $user['id'];
    if (!$owner && !$user['is_admin'] && (!$live || $live['uploadId'] !== $id || ($_GET['run'] ?? null) !== $live['runId'] || (int)$page !== $live['slide'])) fail(403, 'Diese Folie ist gerade nicht freigegeben.');
    $path = presentation_path($id) . '/' . (int)$page . '.jpg';
    if (!is_file($path) || is_link($path)) fail(404, 'Folie nicht gefunden.');
    session_write_close();
    header('Content-Type: image/jpeg');
    header('Cache-Control: private, no-store');
    header('Content-Length: ' . filesize($path));
    if ($_SERVER['REQUEST_METHOD'] === 'GET') readfile($path);
} catch (Throwable $error) {
    error_log('VSTA slide ' . get_class($error));
    http_response_code(500);
}
