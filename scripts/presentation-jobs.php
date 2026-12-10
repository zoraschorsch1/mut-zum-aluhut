<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit(1);
require dirname(__DIR__) . '/app/bootstrap.php';
$action = $argv[1] ?? '';
$id = $argv[2] ?? '';
if (!in_array($action, ['claim', 'prune'], true) && !preg_match('/\A[a-f0-9]{32}\z/', $id)) exit(1);
if ($action === 'claim') {
    $db->beginTransaction();
    query('UPDATE event SET id=id WHERE id=1');
    query("UPDATE presentation_uploads SET status='error',error=? WHERE status='processing' AND created_at<?", ['Die Aufbereitung wurde unterbrochen. Bitte lade die Datei erneut hoch.', time() - 600]);
    $job = query("SELECT id,format FROM presentation_uploads WHERE status='queued' ORDER BY created_at LIMIT 1")->fetch();
    if ($job) query("UPDATE presentation_uploads SET status='processing',created_at=? WHERE id=?", [time(), $job['id']]);
    $db->commit(); echo encode($job ?: null);
} elseif ($action === 'finish') {
    $result = '/var/lib/vsta-render/results/' . $id;
    $pages = (int)($argv[3] ?? 0);
    if ($pages < 1 || $pages > PRESENTATION_MAX_PAGES) exit(1);
    $db->beginTransaction(); query('UPDATE event SET id=id WHERE id=1');
    $upload = query("SELECT id,format,bytes FROM presentation_uploads WHERE id=? AND status='processing'", [$id])->fetch();
    if (!$upload) { $db->rollBack(); exit; }
    $originalBytes = (int)$upload['bytes'];
    if ($upload['format'] !== 'pdf') throw new RuntimeException('Only PDF jobs can finish');
    $total = 0;
    for ($i=1; $i<=$pages; $i++) {
        $file = $result . '/' . $i . '.jpg';
        if (!is_file($file) || is_link($file) || filesize($file) > 16777216 || file_get_contents($file, false, null, 0, 3) !== "\xff\xd8\xff") throw new RuntimeException('Invalid render output');
        $total += filesize($file);
    }
    if ($total > 104857600 || (int)query('SELECT COALESCE(SUM(bytes),0) FROM presentation_uploads')->fetchColumn() - (int)$upload['bytes'] + $originalBytes + $total > PRESENTATION_STORAGE_LIMIT) throw new RuntimeException('Render storage limit');
    for ($i=1; $i<=$pages; $i++) if (!copy($result . '/' . $i . '.jpg', presentation_path($id) . '/' . $i . '.jpg')) throw new RuntimeException('Copy failed');
    query("UPDATE presentation_uploads SET status='ready',format='pdf',pages=?,bytes=?,error='' WHERE id=?", [$pages, $originalBytes + $total, $id]);
    $db->commit();
} elseif ($action === 'fail') {
    query("UPDATE presentation_uploads SET status='error',error=? WHERE id=? AND status='processing'", ['Die Datei konnte nicht aufbereitet werden. Nur PDF mit maximal 40 MiB und 60 Seiten, ohne Kennwortschutz. Bitte prüfe die PDF und lade sie erneut hoch.', $id]);
} elseif ($action === 'prune') {
    $base = $storage . '/presentations';
    if (is_dir($base)) foreach (new FilesystemIterator($base, FilesystemIterator::SKIP_DOTS) as $entry) {
        $name = $entry->getFilename();
        if (preg_match('/\A[a-f0-9]{32}\z/', $name) && !query('SELECT id FROM presentation_uploads WHERE id=?', [$name])->fetchColumn()) presentation_remove_directory($entry->getPathname());
    }
} else exit(1);
