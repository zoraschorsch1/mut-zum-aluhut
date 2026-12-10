<?php
declare(strict_types=1);
require_once __DIR__ . '/defaults.php';
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/security.php';
require_once __DIR__ . '/test_evening.php';
require_once __DIR__ . '/accounts.php';
require_once __DIR__ . '/ceremony.php';
require_once __DIR__ . '/reset.php';
require_once __DIR__ . '/presentations.php';
require_once __DIR__ . '/questions.php';
require_once __DIR__ . '/sounds.php';
require_once __DIR__ . '/recordings.php';
require_once __DIR__ . '/pizza.php';
require_once __DIR__ . '/election.php';
require_once __DIR__ . '/certificate.php';

umask(0077);
if (!is_dir($storage)) mkdir($storage, 0700, true);
if (!is_dir($storage . '/sessions')) mkdir($storage . '/sessions', 0700, true);
$db = new PDO($config['dsn'], $config['db_user'], $config['db_password'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
]);
$mysql = $db->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
if (!$mysql) {
    $db->exec('PRAGMA foreign_keys = ON');
    $db->exec('PRAGMA busy_timeout = 5000');
    $db->exec('PRAGMA journal_mode = WAL');
}
$suffix = $mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin' : '';
$db->exec('CREATE TABLE IF NOT EXISTS event (id INTEGER PRIMARY KEY, registration_open INTEGER NOT NULL DEFAULT 0, revealed INTEGER NOT NULL DEFAULT 0, current_id VARCHAR(32) NULL, generation INTEGER NOT NULL DEFAULT 1)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS users (id VARCHAR(32) PRIMARY KEY, name VARCHAR(80) NOT NULL, name_key VARCHAR(160) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, words TEXT NOT NULL, bingo TEXT NOT NULL, marked TEXT NOT NULL, presented INTEGER NOT NULL DEFAULT 0)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS user_accounts (user_id VARCHAR(32) PRIMARY KEY, registered_at BIGINT NULL, last_login_at BIGINT NULL, last_seen_at BIGINT NULL, last_action_at BIGINT NULL, login_count INTEGER NOT NULL DEFAULT 0, credential_version INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 0, password_reset_at BIGINT NULL, password_changed_at BIGINT NULL, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS pools (kind VARCHAR(16) PRIMARY KEY, terms TEXT NOT NULL)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS ratings (reviewer_id VARCHAR(32) NOT NULL, target_id VARCHAR(32) NOT NULL, scores TEXT NULL, guesses TEXT NOT NULL, PRIMARY KEY (reviewer_id,target_id), FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (target_id) REFERENCES users(id) ON DELETE CASCADE)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS attempts (bucket VARCHAR(64) PRIMARY KEY, hits INTEGER NOT NULL, since_time BIGINT NOT NULL)' . $suffix);
if (!$mysql) $db->exec('CREATE INDEX IF NOT EXISTS attempts_since_time ON attempts (since_time)');
$db->exec('CREATE TABLE IF NOT EXISTS pizza_orders (user_id VARCHAR(32) PRIMARY KEY,size VARCHAR(8) NOT NULL,wish VARCHAR(200) NOT NULL,revision INTEGER NOT NULL,updated_at BIGINT NOT NULL,FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS settings (setting_key VARCHAR(40) PRIMARY KEY, setting_value TEXT NOT NULL)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS test_talks (user_id VARCHAR(32) PRIMARY KEY, title VARCHAR(200) NOT NULL, content TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)' . $suffix);
$db->exec("CREATE TABLE IF NOT EXISTS presentation_uploads (id VARCHAR(32) PRIMARY KEY,user_id VARCHAR(32) NOT NULL UNIQUE,format VARCHAR(8) NOT NULL,status VARCHAR(16) NOT NULL,bytes BIGINT NOT NULL,pages INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL,created_at BIGINT NOT NULL,FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)" . $suffix);
$db->exec("CREATE TABLE IF NOT EXISTS presentation_profiles (user_id VARCHAR(32) PRIMARY KEY,is_presenter INTEGER NOT NULL DEFAULT 1,title VARCHAR(140) NOT NULL DEFAULT '',description TEXT NOT NULL,upload_id VARCHAR(32) NULL,started_at BIGINT NULL,FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)" . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS presentation_live (id INTEGER PRIMARY KEY,run_id VARCHAR(32) NOT NULL,user_id VARCHAR(32) NOT NULL,upload_id VARCHAR(32) NULL,slide INTEGER NOT NULL,revision INTEGER NOT NULL,FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS presentation_timers (live_id INTEGER PRIMARY KEY,duration_seconds INTEGER NOT NULL,remaining_ms BIGINT NOT NULL,started_at_ms BIGINT NULL,revision INTEGER NOT NULL,FOREIGN KEY (live_id) REFERENCES presentation_live(id) ON DELETE CASCADE)' . $suffix);
$insertIgnore = $mysql ? 'INSERT IGNORE' : 'INSERT OR IGNORE';
$db->exec('CREATE TABLE IF NOT EXISTS question_sounds (slot INTEGER PRIMARY KEY,name VARCHAR(100) NOT NULL,format VARCHAR(4) NOT NULL,bytes INTEGER NOT NULL,duration_ms INTEGER NOT NULL,version VARCHAR(32) NOT NULL,data '.($mysql?'MEDIUMBLOB':'BLOB').' NOT NULL)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS question_sound_options (slot INTEGER PRIMARY KEY,enabled INTEGER NOT NULL DEFAULT 1,FOREIGN KEY (slot) REFERENCES question_sounds(slot) ON DELETE CASCADE)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS player_recordings (id VARCHAR(32) PRIMARY KEY,user_id VARCHAR(32) NULL UNIQUE,owner_name VARCHAR(80) NOT NULL,duration_ms INTEGER NOT NULL,version VARCHAR(32) NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,data '.($mysql?'MEDIUMBLOB':'BLOB').' NOT NULL,FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS recording_phrases (id VARCHAR(32) PRIMARY KEY,text VARCHAR(200) NOT NULL)' . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS recording_phrase_choices (user_id VARCHAR(32) PRIMARY KEY,phrase_id VARCHAR(32) NOT NULL UNIQUE,FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY (phrase_id) REFERENCES recording_phrases(id))' . $suffix);
$db->exec("CREATE TABLE IF NOT EXISTS presentation_questions (id VARCHAR(32) PRIMARY KEY,run_id VARCHAR(32) NOT NULL,asker_id VARCHAR(32) NOT NULL,presenter_id VARCHAR(32) NOT NULL,status VARCHAR(16) NOT NULL,created_at BIGINT NOT NULL,accepted_at BIGINT NULL,ended_at BIGINT NULL,duration_ms BIGINT NULL,resume_timer INTEGER NOT NULL DEFAULT 0,FOREIGN KEY (asker_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY (presenter_id) REFERENCES users(id) ON DELETE CASCADE)" . $suffix);
$db->exec('CREATE TABLE IF NOT EXISTS question_strokes (id VARCHAR(32) NOT NULL,question_id VARCHAR(32) NOT NULL,page INTEGER NOT NULL,points TEXT NOT NULL,color VARCHAR(8) NOT NULL,PRIMARY KEY (question_id,id),FOREIGN KEY (question_id) REFERENCES presentation_questions(id) ON DELETE CASCADE)' . $suffix);
if (!$mysql) {
    $db->exec('CREATE INDEX IF NOT EXISTS questions_run_status ON presentation_questions(run_id,status,created_at)');
    $db->exec('CREATE INDEX IF NOT EXISTS questions_asker_created ON presentation_questions(asker_id,created_at)');
    $db->exec("CREATE UNIQUE INDEX IF NOT EXISTS questions_one_active ON presentation_questions(status) WHERE status='active'");
    $db->exec("CREATE UNIQUE INDEX IF NOT EXISTS questions_one_open_per_user ON presentation_questions(asker_id) WHERE status IN ('active','pending')");
}
$db->exec('CREATE TABLE IF NOT EXISTS election_options (user_id VARCHAR(32) PRIMARY KEY,excluded INTEGER NOT NULL DEFAULT 0,FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)' . $suffix);
// Existing live talks gain a paused timer without changing their run or slide.
$db->exec($insertIgnore . ' INTO presentation_timers (live_id,duration_seconds,remaining_ms,started_at_ms,revision) SELECT id,300,300000,NULL,1 FROM presentation_live');
// Preserve existing accounts; historical timestamps cannot be reconstructed.
$db->exec($insertIgnore . ' INTO user_accounts (user_id) SELECT id FROM users');
$db->exec($insertIgnore . " INTO presentation_profiles (user_id,is_presenter,title,description) SELECT id,CASE WHEN is_admin=1 THEN 0 ELSE 1 END,'','' FROM users");
$db->exec($insertIgnore . ' INTO event (id) VALUES (1)');
if (!query("SELECT 1 FROM settings WHERE setting_key='recording_phrases_initialized'")->fetchColumn()) {
    $db->beginTransaction();query('UPDATE event SET id=id WHERE id=1');
    if (!query("SELECT 1 FROM settings WHERE setting_key='recording_phrases_initialized'")->fetchColumn()) {
        foreach(initial_recording_phrases() as $phrase) query('INSERT INTO recording_phrases (id,text) VALUES (?,?)',[bin2hex(random_bytes(16)),$phrase]);
        save_setting('recording_phrases_initialized','1');
    }
    $db->commit();
}
$pinSettingCreated = $db->exec($insertIgnore . " INTO settings (setting_key,setting_value) VALUES ('registration_pin_hash','')");
if ($pinSettingCreated === 1) $db->exec('UPDATE event SET registration_open=0 WHERE id=1');
$db->exec($insertIgnore . " INTO settings (setting_key,setting_value) VALUES ('test_evening','0')");
$db->exec($insertIgnore . " INTO settings (setting_key,setting_value) VALUES ('presentation_profiles_open','1')");
$db->exec($insertIgnore . " INTO settings (setting_key,setting_value) VALUES ('presentation_uploads_open','1')");
$db->exec($insertIgnore . " INTO attempts (bucket,hits,since_time) VALUES ('__lock',0,0)");
$db->exec($insertIgnore . " INTO settings (setting_key,setting_value) VALUES ('questions_open','1')");
foreach (['question_limit'=>'3','question_request_seconds'=>'30','question_rejection_seconds'=>'60'] as $key=>$value) {
    $db->prepare($insertIgnore . ' INTO settings (setting_key,setting_value) VALUES (?,?)')->execute([$key,$value]);
}
$db->exec($insertIgnore . " INTO settings (setting_key,setting_value) VALUES ('bingo_open','1')");
$seed = $db->prepare($insertIgnore . ' INTO pools (kind,terms) VALUES (?,?)');
foreach (default_pools() as $kind => $terms) $seed->execute([$kind, json_encode($terms, JSON_UNESCAPED_UNICODE)]);

if (PHP_SAPI !== 'cli') {
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    ini_set('session.gc_maxlifetime', '86400');
    // Distribution defaults may disable PHP GC for their own session directory.
    ini_set('session.gc_probability', '1');
    ini_set('session.gc_divisor', '100');
    session_save_path($storage . '/sessions');
    // Distinct local installations/ports must not overwrite each other's cookies.
    session_name((local_development() ? 'vsta_' : '__Host-vsta_') . substr(hash('sha256', $config['dsn']), 0, 12));
    session_set_cookie_params(['lifetime' => 86400, 'path' => '/', 'secure' => !local_development(), 'httponly' => true, 'samesite' => 'Lax']);
    limit_new_sessions();
    session_start();
    enforce_session_expiry();
    $_SESSION['csrf'] ??= bin2hex(random_bytes(24));
}

function query(string $sql, array $params = []): PDOStatement
{
    global $db;
    $statement = $db->prepare($sql);
    $statement->execute($params);
    return $statement;
}
function encode(mixed $value): string { return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR); }
function norm(string $value): string
{
    $value = trim(preg_replace('/\s+/u', ' ', $value));
    return strtr(mb_strtolower($value, 'UTF-8'), ['ä' => 'ae', 'ö' => 'oe', 'ü' => 'ue', 'ß' => 'ss']);
}
function pool(string $kind): array { return json_decode(query('SELECT terms FROM pools WHERE kind=?', [$kind])->fetchColumn(), true); }
function sample(array $items, int $count): array
{
    for ($i = count($items) - 1; $i > 0; $i--) {
        $j = random_int(0, $i);
        [$items[$i], $items[$j]] = [$items[$j], $items[$i]];
    }
    return array_slice($items, 0, $count);
}
function current_event(): array { return query('SELECT * FROM event WHERE id=1')->fetch(); }
function registration_pin_hash(): string { return (string)query("SELECT setting_value FROM settings WHERE setting_key='registration_pin_hash'")->fetchColumn(); }
function test_evening_active(): bool { return query("SELECT setting_value FROM settings WHERE setting_key='test_evening'")->fetchColumn() === '1'; }
function current_user(): ?array
{
    global $sessionExpired;
    if (empty($_SESSION['uid'])) return null;
    $user = account_by_id($_SESSION['uid']);
    if ($user && (int)($user['credential_version'] ?? 1) !== (int)($_SESSION['credential_version'] ?? 1)) {
        $sessionExpired = true;
        return null;
    }
    return $user;
}
function fail(int $status, string $message): never
{
    global $db, $sessionExpired;
    if ($db->inTransaction()) $db->rollBack();
    http_response_code($status);
    echo encode(['error' => $message, 'sessionExpired' => (bool)($sessionExpired ?? false)]);
    exit;
}
function require_user(bool $admin = false, bool $allowPasswordChange = false, bool $allowMissingRecording = false, bool $allowMissingPizza = false): array
{
    $user = current_user();
    if (!$user) fail(401, 'Bitte melde dich erneut an.');
    if ($admin && !$user['is_admin']) fail(403, 'Das darf nur der Admin.');
    if (!$allowPasswordChange && !empty($user['must_change_password'])) fail(403, 'Bitte ändere zuerst dein vorläufiges Kennwort.');
    if (!$allowMissingPizza && !$allowPasswordChange) require_pizza($user);
    if (!$allowMissingRecording && !$allowPasswordChange) require_recording($user);
    return $user;
}
function bingo_open(): bool
{
    return query("SELECT setting_value FROM settings WHERE setting_key='bingo_open'")->fetchColumn() === '1';
}

function bingo_lines(array $marked): int
{
    $set = array_fill_keys($marked, true);
    $lines = [];
    for ($r = 0; $r < 4; $r++) {
        $lines[] = [$r * 4, $r * 4 + 1, $r * 4 + 2, $r * 4 + 3];
        $lines[] = [$r, $r + 4, $r + 8, $r + 12];
    }
    $lines[] = [0, 5, 10, 15];
    $lines[] = [3, 6, 9, 12];
    return count(array_filter($lines, fn($line) => count(array_intersect($line, array_keys($set))) === 4));
}
function guess_hits(array $guesses, array $words): int
{
    return count(array_intersect(array_unique(array_map('norm', $guesses)), array_unique(array_map('norm', $words))));
}
function public_state(bool $stage = false): array
{
    $state = consistent_read(fn() => build_public_state($stage));
    if (PHP_SAPI !== 'cli') header('X-Server-Time-Ms: ' . presentation_now_ms());
    return $state;
}

/** A reveal flag and its words must always come from the same committed event. */
function consistent_read(callable $read): mixed
{
    global $db, $mysql;
    if ($mysql) $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $db->beginTransaction();
    try {
        $result = $read();
        $db->commit();
        return $result;
    } catch (Throwable $error) {
        if ($db->inTransaction()) $db->rollBack();
        throw $error;
    }
}

function build_public_state(bool $stage = false): array
{
    global $config, $sessionExpired;
    $event = current_event();
    $user = current_user();
    $setup = !(bool)query('SELECT COUNT(*) FROM users WHERE is_admin=1')->fetchColumn();
    $localSetup = local_setup_allowed();
    $out = [
        'csrf' => $_SESSION['csrf'], 'setupNeeded' => $setup, 'localSetup' => $localSetup,
        'sessionExpired' => (bool)($sessionExpired ?? false),
        'event' => ['registrationOpen' => (bool)$event['registration_open'] && registration_pin_hash() !== '', 'revealed' => (bool)$event['revealed'], 'currentId' => $event['current_id'], 'generation' => (int)$event['generation'], 'testEvening' => test_evening_active(), 'profileEditingOpen' => presentation_access_open('profile'), 'uploadsOpen' => presentation_access_open('uploads'), 'questionsOpen'=>questions_open(), 'questionRules'=>question_rules(), 'bingoOpen'=>bingo_open()],
        'me' => null,
    ];
    if (!$user) return $out;
    if (!empty($user['must_change_password'])) {
        $out['me'] = ['id' => $user['id'], 'name' => $user['name'], 'admin' => false, 'passwordChangeRequired' => true];
        return $out;
    }
    if (!$stage || !$user['is_admin']) $out['pizza'] = pizza_state($user);
    if (pizza_required($user)) {
        $out['me']=['id'=>$user['id'],'name'=>$user['name'],'admin'=>false,'pizzaRequired'=>true];
        return $out;
    }
    $out['recording'] = $user['is_admin'] ? null : player_recording($user['id']);
    $out['recordingPhrases'] = recording_phrase_state($user);
    if (recordings_enabled() && !$user['is_admin'] && !$out['recording']) {
        $out['me']=['id'=>$user['id'],'name'=>$user['name'],'admin'=>false,'recordingRequired'=>true];
        return $out;
    }
    $out['election'] = public_election($user);
    if ($user['is_admin']) $out['questionAudio'] = question_audio_state();
    if ($stage) {
        $out['me'] = ['id' => $user['id'], 'name' => $user['name'], 'admin' => false];
        $out['livePresentation'] = presentation_live();
        // Derive the screen from persistent event data, including after a TV reload.
        $out['stagePhase'] = match (true) {
            (bool)$event['revealed'] => 'ceremony',
            $out['election']['status'] === 'voting' => 'election',
            $out['livePresentation'] !== null => 'presentation',
            (bool)query('SELECT 1 FROM presentation_profiles WHERE started_at IS NOT NULL LIMIT 1')->fetchColumn() => 'pause',
            $out['election']['status'] === 'complete' => 'moderator',
            default => 'waiting',
        };
        if ($event['revealed']) $out['ceremony'] = public_ceremony(ceremony_results());
        return $out;
    }
    if (!$user['is_admin'] && $out['election']['status'] === 'voting') {
        $out['me'] = ['id'=>$user['id'],'name'=>$user['name'],'admin'=>false];
        return $out;
    }
    $out['me'] = ['id' => $user['id'], 'name' => $user['name'], 'admin' => (bool)$user['is_admin'], 'words' => json_decode($user['words'], true), 'bingo' => json_decode($user['bingo'], true), 'marked' => json_decode($user['marked'], true)];
    $out['me']['presentation'] = presentation_public(presentation_profile($user['id']), $event);
    if (!$out['me']['presentation']['isPresenter']) $out['me']['words'] = [];
    $out['livePresentation'] = presentation_live();
    $out['participants'] = [];
    // One query for the whole roster: avoid two additional SQL queries per guest per poll.
    foreach (query("SELECT u.id,u.name,u.presented,u.id AS user_id,COALESCE(p.is_presenter,1) AS is_presenter,COALESCE(p.title,'') AS title,COALESCE(p.description,'') AS description,p.upload_id,a.status,a.pages,a.format,a.error,t.title AS demo_title FROM users u LEFT JOIN presentation_profiles p ON p.user_id=u.id LEFT JOIN presentation_uploads a ON a.id=p.upload_id LEFT JOIN test_talks t ON t.user_id=u.id WHERE u.is_admin=0 ORDER BY u.name")->fetchAll() as $p) {
        $profile = presentation_public($p, $event);
        $out['participants'][] = ['id'=>$p['id'],'name'=>$p['name'],'presented'=>(bool)$p['presented'],'isPresenter'=>$profile['isPresenter'],'title'=>$profile['title'],'description'=>$profile['description'],'ready'=>$profile['ready']];
    }
    if ($out['event']['testEvening']) {
        $talks = [];
        foreach (query('SELECT * FROM test_talks')->fetchAll() as $talk) $talks[$talk['user_id']] = $talk;
        foreach ($out['participants'] as &$participant) {
            $talk = $talks[$participant['id']] ?? null;
            if ($talk && ($participant['presented'] || $user['is_admin'])) {
                $participant['testTalk'] = ['title' => $talk['title'], 'paragraphs' => json_decode($talk['content'], true), 'question' => $talk['question'], 'answer' => $talk['answer']];
            }
        }
        unset($participant);
    }
    $out['ratings'] = array_map(fn($r) => ['targetId' => $r['target_id'], 'scores' => $r['scores'] ? json_decode($r['scores'], true) : null, 'guesses' => json_decode($r['guesses'], true)], query('SELECT target_id,scores,guesses FROM ratings WHERE reviewer_id=?', [$user['id']])->fetchAll());
    if ($user['is_admin']) {
        $out['adminUsers'] = admin_user_statistics();
        $out['recordingUsers'] = recording_admin_state();
        $out['questionHistory'] = question_history();
        $out['pools'] = ['words' => pool('words'), 'bingo' => pool('bingo')];
        $out['adminSettings'] = ['registrationPinConfigured' => registration_pin_hash() !== '', 'certificatePresident2Name'=>certificate_president2_name()];
    }
    if ($event['revealed']) {
        $results = ceremony_results();
        $out['ceremony'] = public_ceremony($results);
        if ($out['ceremony']['complete']) {
            $out['results'] = $results;
            $out['certificateAvailable'] = !$user['is_admin'] && certificate_president2_name() !== '' && $out['election']['status'] === 'complete';
        }
    }
    return $out;
}

function calculate_results(): array
{
        $allUsers = query('SELECT id,name,words,marked FROM users WHERE is_admin=0')->fetchAll();
        $wordsById = [];
        $normalizedWords = [];
        foreach ($allUsers as $p) {
            $wordsById[$p['id']] = json_decode($p['words'], true);
            $normalizedWords[$p['id']] = array_unique(array_map('norm', $wordsById[$p['id']]));
        }
        // Stream once instead of retaining and scanning every rating for every guest.
        $totals = []; $votes = []; $hits = [];
        foreach (query('SELECT reviewer_id,target_id,scores,guesses FROM ratings') as $rating) {
            $target = $rating['target_id'];
            $reviewer = $rating['reviewer_id'];
            if ($rating['scores'] !== null) {
                $votes[$target] = ($votes[$target] ?? 0) + 1;
                $totals[$target] ??= [0, 0, 0];
                foreach (json_decode($rating['scores'], true) as $i => $value) $totals[$target][$i] += $value;
            }
            $guesses = array_unique(array_map('norm', json_decode($rating['guesses'], true)));
            $hits[$reviewer] = ($hits[$reviewer] ?? 0) + count(array_intersect($guesses, $normalizedWords[$target] ?? []));
        }
        $questionStats=question_statistics();
        $results = [];
        foreach ($allUsers as $p) {
            $count = $votes[$p['id']] ?? 0;
            $averages = $count ? array_map(fn($sum) => $sum / $count, $totals[$p['id']]) : null;
            $results[] = ['id' => $p['id'], 'name' => $p['name'], 'words' => $wordsById[$p['id']], 'averages' => $averages, 'average' => $averages ? array_sum($averages) / 3 : null, 'votes' => $count, 'hits' => $hits[$p['id']] ?? 0, 'bingoLines' => bingo_lines(json_decode($p['marked'], true)), 'questions'=>$questionStats[$p['id']]??[]];
        }
        return $results;
}
