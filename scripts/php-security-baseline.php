<?php
declare(strict_types=1);

/** Reviewed 2026-11-29; this baseline does not replace ongoing vendor updates. */
function php_security_baseline(string $version, array $os, array $packages, string $binary): bool
{
    $branch = implode('.', array_slice(explode('.', $version), 0, 2));
    $minimum = ['8.4' => '8.4.28', '8.5' => '8.5.13', '8.6' => '8.6.0'][$branch] ?? null;
    if ($minimum !== null && version_compare($version, $minimum, '>=')) return true;
    // Ubuntu's signed resolute-security package backports the November fixes.
    // Pin the reviewed package revision; never accept arbitrary old 8.5.4 builds.
    if ($version !== '8.5.4' || ($os['ID'] ?? '') !== 'ubuntu' || ($os['VERSION_ID'] ?? '') !== '26.04'
        || $binary !== '/usr/bin/php8.5') return false;
    foreach (['php8.5-cli', 'php8.5-common', 'php8.5-fpm'] as $package) {
        if (($packages[$package] ?? '') !== '8.5.4-0ubuntu1.6') return false;
    }
    return true;
}
