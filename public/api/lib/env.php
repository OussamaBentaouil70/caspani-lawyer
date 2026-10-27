<?php

/**
 * Reads KEY=VALUE pairs from a .env file into an array (blank lines and # comments are ignored,
 * surrounding single or double quotes are removed). Existing environment variables take precedence.
 */
function load_env(string $path): array
{
    $values = [];
    if (is_readable($path)) {
        foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#' || strpos($line, '=') === false) {
                continue;
            }
            [$key, $value] = array_map('trim', explode('=', $line, 2));
            if (preg_match('/^(["\'])(.*)\1$/', $value, $m)) {
                $value = $m[2];
            }
            $values[$key] = $value;
        }
    }
    foreach ($values as $key => $value) {
        $fromServer = getenv($key);
        if ($fromServer !== false && $fromServer !== '') {
            $values[$key] = $fromServer;
        }
    }
    return $values;
}

/**
 * Mail settings for send.php. The first .env found is used, in this order:
 *   1. one level above the web root (on Hostinger: next to public_html — the safest place)
 *   2. the web root (public_html/.env)
 *   3. this api folder (api/.env)
 * Both naming styles are accepted: SMTP_HOST/SMTP_USER/SMTP_PASS/SMTP_SECURE/MAIL_FROM
 * and MAIL_HOST/MAIL_USERNAME/MAIL_PASSWORD/MAIL_ENCRYPTION/MAIL_FROM_ADDRESS.
 */
function load_mail_config(string $apiDir): array
{
    $config = [];
    foreach ([dirname($apiDir, 2) . '/.env', dirname($apiDir) . '/.env', $apiDir . '/.env'] as $candidate) {
        if (is_file($candidate)) {
            $config = load_env($candidate);
            break;
        }
    }
    $aliases = [
        'SMTP_HOST' => 'MAIL_HOST',
        'SMTP_PORT' => 'MAIL_PORT',
        'SMTP_SECURE' => 'MAIL_ENCRYPTION',
        'SMTP_USER' => 'MAIL_USERNAME',
        'SMTP_PASS' => 'MAIL_PASSWORD',
        'MAIL_FROM' => 'MAIL_FROM_ADDRESS',
    ];
    foreach ($aliases as $name => $alias) {
        if (($config[$name] ?? '') === '' && ($config[$alias] ?? '') !== '') {
            $config[$name] = $config[$alias];
        }
    }
    if (($config['MAIL_FROM'] ?? '') === '' && ($config['SMTP_USER'] ?? '') !== '') {
        $config['MAIL_FROM'] = $config['SMTP_USER'];
    }
    return $config;
}
