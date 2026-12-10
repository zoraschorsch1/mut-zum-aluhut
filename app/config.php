<?php
declare(strict_types=1);

// This file and config.local.php must stay outside the public document root.
$configFile = getenv('VSTA_CONFIG_FILE') ?: dirname(__DIR__) . '/config.local.php';
$config = is_file($configFile) ? require $configFile : [];
$storage = getenv('VSTA_STORAGE') ?: dirname(__DIR__) . '/storage';
$config += [
    'dsn' => getenv('VSTA_DSN') ?: 'sqlite:' . $storage . '/vsta.sqlite',
    'db_user' => getenv('VSTA_DB_USER') ?: null,
    'db_password' => getenv('VSTA_DB_PASSWORD') ?: null,
    'setup_token' => getenv('VSTA_SETUP_TOKEN') ?: '',
    'public_origin' => getenv('VSTA_PUBLIC_ORIGIN') ?: '',
    // Only infrastructure proxies belong here. This is NOT a visitor allowlist.
    'trusted_proxies' => [],
    'max_participants' => 100,
    'guest_idle_seconds' => 21600,
    'guest_absolute_seconds' => 86400,
    'admin_idle_seconds' => 1800,
    'admin_absolute_seconds' => 28800,
];

if (!is_int($config['max_participants']) || $config['max_participants'] < 4 || $config['max_participants'] > 200) {
    throw new RuntimeException('max_participants must be an integer between 4 and 200');
}

if ($config['public_origin'] !== '') {
    $originParts = parse_url($config['public_origin']);
    if (!$originParts || ($originParts['scheme'] ?? '') !== 'https' || empty($originParts['host'])
        || isset($originParts['user']) || isset($originParts['pass']) || isset($originParts['query']) || isset($originParts['fragment'])
        || !in_array($originParts['path'] ?? '', ['', '/'], true) || preg_match('/[\r\n]/', $config['public_origin'])) {
        throw new RuntimeException('public_origin must be an HTTPS origin without credentials, query or path');
    }
}

function local_development(): bool
{
    // VSTA_LOCAL cannot disable HTTPS on a real PHP-FPM/Apache installation.
    return PHP_SAPI === 'cli-server' && getenv('VSTA_LOCAL') === '1';
}

function local_setup_allowed(): bool
{
    return local_development() && in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true);
}

function connection_is_https(): bool
{
    global $config;
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') return true;
    // Never trust forwarded headers from arbitrary visitors.
    return in_array($_SERVER['REMOTE_ADDR'] ?? '', $config['trusted_proxies'], true)
        && strtolower($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}
