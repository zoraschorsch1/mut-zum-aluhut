<?php
declare(strict_types=1);
ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('log_errors', '1');
ini_set('zend.exception_ignore_args', '1');
require_once __DIR__ . '/config.php';

header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
header('Permissions-Policy: camera=(), microphone=(self), geolocation=()');
header('Cache-Control: no-store');

// No implicit index fallback or PHP PATH_INFO endpoints.
if (!in_array(parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH), ['/', '/index.php', '/api.php', '/upload.php', '/slide.php', '/docs', '/docs/', '/presentation-upload', '/certificate'], true)) {
    http_response_code(404);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"error":"Diese Seite wurde nicht gefunden."}';
    exit;
}

if (!local_development()) {
    if (!connection_is_https()) {
        $origin = $config['public_origin'];
        $parts = is_string($origin) ? parse_url($origin) : false;
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET' && $parts
            && ($parts['scheme'] ?? '') === 'https' && !empty($parts['host'])
            && !isset($parts['user']) && !isset($parts['pass']) && !preg_match('/[\r\n]/', $origin)) {
            // Fixed configured origin: no Host header injection or untrusted request paths.
            header('Location: ' . rtrim($origin, '/') . '/', true, 308);
        } else {
            http_response_code(426);
            header('Content-Type: application/json; charset=utf-8');
            echo '{"error":"Im Produktionsbetrieb ist HTTPS erforderlich."}';
        }
        exit;
    }
    header('Strict-Transport-Security: max-age=31536000');
}

// Reject unexpected authorities before opening a database or creating a session.
// This also prevents a hostile DNS name from accessing the local setup endpoint.
$host = strtolower($_SERVER['HTTP_HOST'] ?? '');
$authority = parse_url('http://' . $host);
$validAuthority = $authority && isset($authority['host']) && !isset($authority['user']) && !isset($authority['pass'])
    && !isset($authority['path']) && !isset($authority['query']) && !isset($authority['fragment'])
    && !preg_match('/[\s\\\\]/', $host);
if (local_development()) {
    $hostname = $authority['host'] ?? '';
    $hostAllowed = $validAuthority && (in_array($hostname, ['localhost', '[::1]', strtolower(gethostname())], true)
        || filter_var(trim($hostname, '[]'), FILTER_VALIDATE_IP) !== false);
} else {
    if ($config['public_origin'] === '') {
        http_response_code(503);
        header('Content-Type: application/json; charset=utf-8');
        echo '{"error":"Die öffentliche HTTPS-Adresse muss zuerst konfiguriert werden."}';
        exit;
    }
    $expected = parse_url($config['public_origin']);
    $hostAllowed = $validAuthority && ($authority['host'] ?? '') === strtolower($expected['host'])
        && ($authority['port'] ?? 443) === ($expected['port'] ?? 443);
}
if (!$hostAllowed) {
    http_response_code(421);
    header('Content-Type: application/json; charset=utf-8');
    echo '{"error":"Diese Website-Adresse ist nicht freigegeben."}';
    exit;
}
