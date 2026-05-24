#!/usr/bin/env node

const { spawnSync } = require('node:child_process');

function stripWrappingQuotes(value) {
  if (!value) {
    return value;
  }

  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }

  return trimmed;
}

['DATABASE_URL', 'API_PREFIX', 'CORS_ORIGIN', 'FRONTEND_URL'].forEach((key) => {
  if (process.env[key]) {
    process.env[key] = stripWrappingQuotes(process.env[key]);
  }
});

function run(command, args) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: process.env,
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status || 1);
 }
}

run('./node_modules/.bin/prisma', ['migrate', 'deploy']);
run('node', ['dist/main']);
