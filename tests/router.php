<?php
// ONLY the isolated test server uses this router. Never deploy tests/.
declare(strict_types=1);
$testStorage = realpath(getenv('VSTA_STORAGE') ?: '');
$runtime = realpath(dirname(__DIR__) . '/.runtime');
if (getenv('VSTA_TEST_ROUTER') !== '1' || !$testStorage || !$runtime || !str_starts_with($testStorage, $runtime . DIRECTORY_SEPARATOR . 'security-')) {
    http_response_code(500);
    exit('Test router requires isolated test storage.');
}
if (getenv('VSTA_TEST_HTTPS') === '1') $_SERVER['HTTPS'] = 'on';
if (isset($_SERVER['HTTP_X_TEST_CLIENT_IP']) && filter_var($_SERVER['HTTP_X_TEST_CLIENT_IP'], FILTER_VALIDATE_IP)) $_SERVER['REMOTE_ADDR'] = $_SERVER['HTTP_X_TEST_CLIENT_IP'];
return false;
