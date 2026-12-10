<?php
declare(strict_types=1);

const PRESENTATION_MAX_BYTES = 41943040;
const PRESENTATION_MAX_PAGES = 60;
const PRESENTATION_STORAGE_LIMIT = 2147483648;

function presentation_now_ms(): int { return (int)floor(microtime(true) * 1000); }

function presentation_access_open(string $kind): bool
{
    $key = $kind === 'profile' ? 'presentation_profiles_open' : 'presentation_uploads_open';
    return query('SELECT setting_value FROM settings WHERE setting_key=?', [$key])->fetchColumn() === '1';
}

function presentation_timer(): array
{
    $timer = query('SELECT * FROM presentation_timers WHERE live_id=1')->fetch();
    return ['durationSeconds'=>(int)$timer['duration_seconds'], 'remainingMs'=>(int)$timer['remaining_ms'],
        'startedAtMs'=>$timer['started_at_ms'] === null ? null : (int)$timer['started_at_ms'], 'revision'=>(int)$timer['revision']];
}

/** Caller holds the event write transaction, shared with start, reveal and reset. */
function update_presentation_timer(array $input, array $user): void
{
    $live = presentation_live();
    if (!$live || (!$user['is_admin'] && $live['userId'] !== $user['id'])) fail(403, 'Nur die vortragende Person oder der Admin kann den Timer steuern.');
    if (active_question()) fail(409,'Während einer Zwischenfrage bleibt der Vortragstimer pausiert.');
    $timer = $live['timer'];
    if (($input['runId'] ?? null) !== $live['runId'] || ($input['revision'] ?? null) !== $timer['revision']) fail(409, 'Der Timer oder Vortrag hat sich inzwischen geändert. Bitte aktualisiere die Ansicht.');
    $command = $input['command'] ?? null;
    if (!in_array($command, ['set', 'start', 'pause', 'reset'], true)) fail(422, 'Unbekannte Timer-Aktion.');
    $duration = $timer['durationSeconds'];
    $remaining = $timer['remainingMs'];
    $started = $timer['startedAtMs'];
    $now = presentation_now_ms();
    if ($command === 'set') {
        if ($started !== null) fail(409, 'Bitte pausiere den Timer, bevor du seine Dauer änderst.');
        $seconds = $input['durationSeconds'] ?? null;
        if (!is_int($seconds) || $seconds < 60 || $seconds > 900 || $seconds % 60 !== 0) fail(422, 'Wähle 1 bis 15 Minuten in ganzen Minutenschritten.');
        $duration = $input['durationSeconds'];
        $remaining = $duration * 1000;
    } elseif ($command === 'start') {
        if ($started !== null) fail(409, 'Der Timer läuft bereits.');
        $started = $now;
    } elseif ($command === 'pause') {
        if ($started === null) fail(409, 'Der Timer ist bereits pausiert.');
        $remaining -= $now - $started;
        $started = null;
    } else {
        $remaining = $duration * 1000;
        $started = null;
    }
    query('UPDATE presentation_timers SET duration_seconds=?,remaining_ms=?,started_at_ms=?,revision=revision+1 WHERE live_id=1', [$duration,$remaining,$started]);
}

function presentation_profile(string $id): ?array
{
    $p = query('SELECT p.*,u.presented,u.is_admin,a.status,a.pages,a.error,a.format,a.bytes FROM presentation_profiles p JOIN users u ON u.id=p.user_id LEFT JOIN presentation_uploads a ON a.id=p.upload_id WHERE p.user_id=?', [$id])->fetch();
    if ($p) return $p;
    $user = query('SELECT presented,is_admin FROM users WHERE id=?', [$id])->fetch();
    return $user ? $user + ['user_id'=>$id,'is_presenter'=>!$user['is_admin'],'title'=>'','description'=>'','upload_id'=>null,'status'=>null,'pages'=>0,'started_at'=>null] : null;
}
function presentation_public(array $p, ?array $event = null): array
{
    $event ??= current_event();
    $demo = array_key_exists('demo_title', $p) ? ($p['demo_title'] === null ? false : ['title'=>$p['demo_title']]) : query('SELECT title FROM test_talks WHERE user_id=?', [$p['user_id']])->fetch();
    $ready = (bool)$p['is_presenter'] && ($demo || ($p['title'] !== '' && $p['description'] !== '' && $p['status'] === 'ready'));
    return ['isPresenter' => (bool)$p['is_presenter'], 'title' => $demo ? $demo['title'] : $p['title'],
        'description' => $p['description'], 'ready' => $ready, 'locked' => (bool)$event['revealed'], 'participationLocked' => (bool)$p['presented'],
        'uploadLocked' => (bool)$event['revealed'] || $event['current_id'] === $p['user_id'],
        'upload' => $p['upload_id'] ? ['id' => $p['upload_id'], 'status' => $p['status'], 'pages' => (int)$p['pages'], 'format' => $p['format'], 'error' => $p['error']] : null];
}
function presentation_live(): ?array
{
    $event = current_event();
    if (!$event['current_id'] || $event['revealed']) return null;
    $row = query('SELECT * FROM presentation_live WHERE id=1 AND user_id=?', [$event['current_id']])->fetch();
    if (!$row) return null;
    $p = presentation_profile($row['user_id']);
    if (!$p) return null;
    $demo = query('SELECT content FROM test_talks WHERE user_id=?', [$row['user_id']])->fetchColumn();
    return ['runId' => $row['run_id'], 'userId' => $row['user_id'], 'uploadId' => $row['upload_id'], 'slide' => (int)$row['slide'],
        'questions'=>public_questions($row['run_id'],(int)$row['slide']), 'revision' => (int)$row['revision'], 'timer' => presentation_timer(), 'pages' => $demo ? count(json_decode($demo, true)) : (int)$p['pages'],
        'title' => presentation_public($p, $event)['title'], 'name' => query('SELECT name FROM users WHERE id=?', [$row['user_id']])->fetchColumn(),
        'demoText' => $demo ? (json_decode($demo, true)[(int)$row['slide'] - 1] ?? '') : null];
}
/** Caller holds the event write transaction. */
function start_presentation(?string $id): void
{
    if ($id !== null && !election_decided()) fail(409, 'Vor dem Vortragsstart muss die Moderatorwahl abgeschlossen sein.');
    cancel_questions();
    query('DELETE FROM presentation_live');
    if ($id === null) return;
    $p = presentation_profile($id);
    if (!$p || $p['is_admin'] || !$p['is_presenter']) fail(409, 'Diese Person hält keinen Vortrag.');
    if (!presentation_public($p)['ready']) fail(409, 'Titel, Beschreibung und eine fertig aufbereitete Präsentation sind vor dem Start erforderlich.');
    query('UPDATE presentation_profiles SET started_at=COALESCE(started_at,?) WHERE user_id=?', [time(), $id]);
    query('INSERT INTO presentation_live (id,run_id,user_id,upload_id,slide,revision) VALUES (1,?,?,?,?,1)', [bin2hex(random_bytes(16)), $id, $p['upload_id'], 1]);
    query('INSERT INTO presentation_timers (live_id,duration_seconds,remaining_ms,started_at_ms,revision) VALUES (1,300,300000,NULL,1)');
}
function save_presentation_profile(array $input, array $user): void
{
    if ($user['is_admin']) fail(403, 'Zum Mitspielen brauchst du einen Gastzugang.');
    $profile = presentation_profile($user['id']);
    if (current_event()['revealed']) fail(409, 'Nach der Auflösung bleibt das Vortragsprofil fest.');
    if (!is_bool($input['isPresenter'] ?? null)) fail(422, 'Bitte wähle, ob du einen Vortrag hältst.');
    if ($user['presented'] && $input['isPresenter'] !== (bool)$profile['is_presenter']) fail(409, 'Nach deinem ersten Vortrag bleibt die Teilnahmeart fest.');
    foreach (['title' => 140, 'description' => 1000] as $key => $max) {
        if (!is_string($input[$key] ?? null) || !mb_check_encoding($input[$key], 'UTF-8') || mb_strlen($input[$key]) > $max || str_contains($input[$key], "\0")) fail(422, 'Titel: höchstens 140 Zeichen; Beschreibung: höchstens 1.000 Zeichen.');
    }
    if (!presentation_access_open('profile') && (trim($input['title']) !== $profile['title'] || trim($input['description']) !== $profile['description'])) fail(409, 'Der Admin hat Änderungen an Titel und Beschreibung gesperrt.');
    if ($input['isPresenter'] && count(json_decode($user['words'], true)) === 0) query('UPDATE users SET words=? WHERE id=?', [encode(sample(pool('words'), 3)), $user['id']]);
    query('UPDATE presentation_profiles SET is_presenter=?,title=?,description=? WHERE user_id=?', [$input['isPresenter'] ? 1 : 0, trim($input['title']), trim($input['description']), $user['id']]);
}
function presentation_path(string $id): string
{
    global $storage;
    if (!preg_match('/\A[a-f0-9]{32}\z/', $id)) throw new RuntimeException('Invalid presentation identifier');
    return $storage . '/presentations/' . $id;
}

/** CLI cleanup only, never follows links or paths supplied by a document. */
function presentation_remove_directory(string $directory): void
{
    if (is_link($directory)) { unlink($directory); return; }
    if (!is_dir($directory)) return;
    foreach (new FilesystemIterator($directory, FilesystemIterator::SKIP_DOTS) as $file) {
        if ($file->isDir() && !$file->isLink()) presentation_remove_directory($file->getPathname());
        else unlink($file->getPathname());
    }
    rmdir($directory);
}
