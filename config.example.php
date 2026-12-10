<?php
// Copy to config.local.php outside public/. Environment variables also work.
return [
    // Default: SQLite database in storage/. For a MySQL host use:
    // 'dsn' => 'mysql:host=DB_HOST;dbname=DB_NAME;charset=utf8mb4',
    // 'db_user' => 'DB_USER',
    // 'db_password' => 'DB_PASSWORD',
    // Production domain. Configure after choosing the VPS and domain.
    // 'public_origin' => 'https://party.example.org',
    // Generate with: php -r "echo bin2hex(random_bytes(32));"
    // Keep this private: required again for full reset and the next admin setup.
    // Never commit config.local.php or this secret to Git.
    // 'setup_token' => 'YOUR_RANDOM_SETUP_TOKEN_OF_AT_LEAST_32_CHARACTERS',
    // HTTPS/Secure cookies are mandatory in production. Local HTTP works via start.ps1.
    // Only if a reverse proxy terminates TLS: explicitly list its source IP(s).
    // These are INFRASTRUCTURE proxies, not permitted visitor IPs.
    // 'trusted_proxies' => ['127.0.0.1', '::1'],
    // No visitor IP allowlist, no event-date restriction.
    'max_participants' => 100,      // Includes demo guests; configurable from 4 to 200.
    'guest_idle_seconds' => 21600,    // 6 hours without a successful write
    'guest_absolute_seconds' => 86400, // Re-login after at most 24 hours
    'admin_idle_seconds' => 1800,    // 30 minutes
    'admin_absolute_seconds' => 28800, // 8 hours
];
