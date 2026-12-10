<?php
declare(strict_types=1);

const PASSWORD_OPTIONS = ['memory_cost' => 65536, 'time_cost' => 3, 'threads' => 1];

function new_password_error(#[SensitiveParameter] mixed $password, string $name): ?string
{
    if (!is_string($password) || !mb_check_encoding($password, 'UTF-8') || str_contains($password, "\0")) return 'Bitte verwende ein gültiges Kennwort.';
    $length = mb_strlen($password, 'UTF-8');
    if ($length < 8 || $length > 128) return 'Das Kennwort braucht 8 bis 128 Zeichen. Eine lange Passphrase ist ideal.';
    if (!preg_match('/\p{Lu}/u', $password) || !preg_match('/\p{Ll}/u', $password)
        || !preg_match('/\p{Nd}/u', $password) || !preg_match('/[\p{P}\p{S}]/u', $password)) {
        return 'Das Kennwort braucht mindestens einen Großbuchstaben, einen Kleinbuchstaben, eine Ziffer und ein Sonderzeichen (z. B. !, ? oder #). Leerzeichen zählen nicht als Sonderzeichen.';
    }
    $key = mb_strtolower(trim($password), 'UTF-8');
    static $blocked = null;
    if ($blocked === null) {
        $lines = file(__DIR__ . '/data/common-passwords.txt', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if ($lines === false) throw new RuntimeException('Password blocklist is unavailable');
        $blocked = array_fill_keys(array_map(fn($line) => mb_strtolower(trim($line), 'UTF-8'), $lines), true);
    }
    if (isset($blocked[$key]) || preg_match('/^(.{1,4})\1{3,}$/u', $key)
        || $key === mb_strtolower(trim($name), 'UTF-8')
        || in_array($key, ['123456789012345', '1234567890123456', 'passwordpassword', 'passwortpasswort', 'qwertyuiopasdfgh', 'qwertzuiopasdfgh', 'unter verschluss', 'verschwörungstheorie'], true)) {
        return 'Dieses Kennwort ist zu leicht zu erraten. Bitte wähle eine andere Passphrase.';
    }
    return null;
}

function make_password_hash(#[SensitiveParameter] string $password): string
{
    if (!in_array('argon2id', password_algos(), true)) throw new RuntimeException('Argon2id support is required');
    reserve_hash_work();
    return password_hash($password, PASSWORD_ARGON2ID, PASSWORD_OPTIONS);
}

function reserve_hash_work(): void
{
    // Shared across IPs, names and sessions, before allocating Argon2 memory.
    if (PHP_SAPI !== 'cli') limit_requests([[rate_bucket('hash-work', 'global'), 90, 60]]);
}

function verify_secret(#[SensitiveParameter] string $secret, string $hash): bool
{
    reserve_hash_work();
    return password_verify($secret, $hash);
}

function valid_login_password(#[SensitiveParameter] mixed $password, ?string $hash): bool
{
    if (!is_string($password) || !mb_check_encoding($password, 'UTF-8') || str_contains($password, "\0") || mb_strlen($password, 'UTF-8') > 128) return false;
    // Legacy bcrypt must never accept and rehash a silently truncated >72-byte password.
    if ($hash && password_get_info($hash)['algoName'] === 'bcrypt' && strlen($password) > 72) return false;
    $dummy = '$argon2id$v=19$m=65536,t=3,p=1$M2lnM2p2bUp5Ljd0OVNUMw$LmkEb9s5zErDaZDS6mZCzW88cku85yh7w3T/Kt0lL4I';
    return verify_secret($password, $hash ?: $dummy) && $hash !== null;
}

function limit_new_sessions(): void
{
    global $storage;
    $id = $_COOKIE[session_name()] ?? '';
    if (is_string($id) && preg_match('/\A[a-zA-Z0-9,-]{22,256}\z/', $id)
        && is_file($storage . '/sessions/sess_' . $id)) return;
    limit_requests([
        [rate_bucket('new-session-ip', $_SERVER['REMOTE_ADDR'] ?? 'unknown'), 60, 900],
        [rate_bucket('new-session', 'global'), 300, 900],
    ]);
}

function authenticate_session(string $id, bool $admin): void
{
    global $sessionExpired;
    $sessionExpired = false;
    $version = (int)query('SELECT credential_version FROM user_accounts WHERE user_id=?', [$id])->fetchColumn();
    session_regenerate_id(true);
    $_SESSION = ['uid' => $id, 'admin' => $admin, 'credential_version' => $version, 'authenticated_at' => time(), 'last_activity' => time(), 'csrf' => bin2hex(random_bytes(24))];
}

function clear_authentication(): void
{
    $_SESSION = ['csrf' => bin2hex(random_bytes(24))];
    session_regenerate_id(true);
}

function enforce_session_expiry(): void
{
    global $config, $sessionExpired;
    $sessionExpired = false;
    if (empty($_SESSION['uid'])) return;
    $prefix = !empty($_SESSION['admin']) ? 'admin' : 'guest';
    if (!isset($_SESSION['authenticated_at'], $_SESSION['last_activity'])
        || time() - $_SESSION['authenticated_at'] >= $config[$prefix . '_absolute_seconds']
        || time() - $_SESSION['last_activity'] >= $config[$prefix . '_idle_seconds']) {
        clear_authentication();
        $sessionExpired = true;
    }
}

function touch_session(): void
{
    // Background polling is deliberately not activity.
    if (!empty($_SESSION['uid'])) $_SESSION['last_activity'] = time();
}

function rate_bucket(string $scope, string $identifier): string
{
    return hash('sha256', $scope . ':' . $identifier);
}

/** Reserve attempts atomically before expensive hashing. No IP is permanently blocked. */
function limit_requests(array $limits): array
{
    global $db;
    $db->beginTransaction();
    // A separate short-lived mutex avoids holding the game-state lock while hashing.
    query('UPDATE attempts SET hits=hits WHERE bucket=?', ['__lock']);
    $now = time();
    foreach ($limits as [$bucket, $maximum, $seconds]) {
        $row = query('SELECT hits,since_time FROM attempts WHERE bucket=?', [$bucket])->fetch();
        if ($row && $now - (int)$row['since_time'] < $seconds && (int)$row['hits'] >= $maximum) {
            $db->rollBack();
            $retry = max(1, $seconds - ($now - (int)$row['since_time']));
            header('Retry-After: ' . $retry);
            fail(429, 'Zu viele Versuche. Bitte versuche es in ' . (int)ceil($retry / 60) . ' Minute(n) erneut.');
        }
    }
    $reservations = [];
    foreach ($limits as [$bucket, $maximum, $seconds]) {
        $row = query('SELECT hits,since_time FROM attempts WHERE bucket=?', [$bucket])->fetch();
        if (!$row || $now - (int)$row['since_time'] >= $seconds) {
            query('DELETE FROM attempts WHERE bucket=?', [$bucket]);
            query('INSERT INTO attempts (bucket,hits,since_time) VALUES (?,1,?)', [$bucket, $now]);
            $since = $now;
        } else {
            query('UPDATE attempts SET hits=hits+1 WHERE bucket=?', [$bucket]);
            $since = (int)$row['since_time'];
        }
        $reservations[] = [$bucket, $since];
    }
    // All current limiter windows are <=15 minutes; retain an hour, not a day.
    query('DELETE FROM attempts WHERE since_time < ? AND bucket <> ?', [$now - 3600, '__lock']);
    $db->commit();
    return $reservations;
}

/** Successful PIN checks do not consume the shared budget of guests on one Wi-Fi. */
function refund_requests(array $reservations): void
{
    foreach ($reservations as [$bucket, $since]) query('UPDATE attempts SET hits=hits-1 WHERE bucket=? AND since_time=? AND hits>0', [$bucket, $since]);
}

function valid_setup_token(#[SensitiveParameter] mixed $token): bool
{
    global $config;
    return strlen($config['setup_token']) >= 32 && is_string($token) && hash_equals($config['setup_token'], $token);
}

function auth_limits(string $action, string $name): array
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $limits = [[rate_bucket('auth-ip', $ip), 120, 300], [rate_bucket('auth', 'global'), 600, 300]];
    if (in_array($action, ['reset', 'factory-reset'], true)) $action = 'reset';
    if (in_array($action, ['login', 'reset'], true)) $limits[] = [rate_bucket($action . '-account', norm($name)), 8, 300];
    if (in_array($action, ['reset-user-password', 'change-password', 'admin-role'], true)) $limits[] = [rate_bucket($action . '-account', norm($name)), 8, 300];
    if ($action === 'setup') $limits[] = [rate_bucket('setup', 'global'), 8, 300];
    return $limits;
}

function audit_admin_action(string $action, ?string $actorId, int $generation): void
{
    // Fixed action names and opaque IDs only: no names, bodies, passwords or PINs.
    error_log('VSTA audit ' . encode(['action' => $action, 'actorId' => $actorId, 'generation' => $generation]));
}
