<?php

/**
 * Local test server for the built site (Hostinger's .htaccess does the same in production):
 *   php -S 127.0.0.1:8080 -t dist local-router.php
 * Real files — assets, images and api/send.php — are served as they are; every other address,
 * such as /thank-you, gets index.html so the single-page app can show it.
 */
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$file = __DIR__ . '/dist' . $path;

// The settings and library folders are never served (production: api/.htaccess)
if (preg_match('#^/api/(\.|vendor/|lib/|composer\.)#', $path)) {
    http_response_code(403);
    exit('Forbidden');
}

if ($path !== '/' && is_file($file)) {
    return false;
}

header('Content-Type: text/html; charset=utf-8');
readfile(__DIR__ . '/dist/index.html');
