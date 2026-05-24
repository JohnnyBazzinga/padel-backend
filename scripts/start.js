#!/usr/bin/env node

const { readFileSync, writeFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const prismaBinary = './node_modules/.bin/prisma';
const schemaPath = join(process.cwd(), 'prisma', 'schema.prisma');
const migrationLockPath = join(process.cwd(), 'prisma', 'migrations', 'migration_lock.toml');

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

function syncEnvValues() {
  ['DATABASE_URL', 'API_PREFIX', 'CORS_ORIGIN', 'FRONTEND_URL'].forEach((key) => {
    if (process.env[key]) {
      process.env[key] = stripWrappingQuotes(process.env[key]);
    }
  });
}

function extractSchemaProvider() {
  if (!existsSync(schemaPath)) {
    return null;
  }

  const schemaContent = readFileSync(schemaPath, 'utf8');
  const match = schemaContent.match(/datasource\s+db\s*{[\s\S]*?provider\s*=\s*"(.*?)"/m);
  return match?.[1] || null;
}

function repairMigrationLockProvider(expectedProvider) {
  if (!expectedProvider) {
    return;
  }

  if (!existsSync(migrationLockPath)) {
    return;
  }

  const lockContent = readFileSync(migrationLockPath, 'utf8');
  if (lockContent.includes(`provider = "${expectedProvider}"`)) {
    return;
  }

  writeFileSync(migrationLockPath, `provider = "${expectedProvider}"\\n`, 'utf8');
  console.log(`[startup] Rewrote migration_lock provider to "${expectedProvider}".`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: options.captureOutput ? ['inherit', 'pipe', 'pipe'] : 'inherit',
    env: process.env,
    encoding: 'utf8',
  });

  if (result.error) {
    return { status: 1, output: String(result.error && result.error.message) };
  }

  const output = options.captureOutput ? [result.stdout, result.stderr].filter(Boolean).join('\n') : '';
  if (options.captureOutput && output) {
    console.log(output);
  }

  return { status: result.status ?? 0, output };
}

function runPrismaMigrateDeploy() {
  const output = run(prismaBinary, ['migrate', 'deploy'], { captureOutput: true });
  return output;
}

syncEnvValues();

if (process.env.NODE_ENV !== 'test') {
  const schemaProvider = extractSchemaProvider();
  if (schemaProvider) {
    repairMigrationLockProvider(schemaProvider);
  }

  let migrationResult = runPrismaMigrateDeploy();
  if (migrationResult.status !== 0 && /<PROVIDER NOT FOUND>/i.test(migrationResult.output)) {
    const lockIssueProvider = schemaProvider;
    if (lockIssueProvider) {
      repairMigrationLockProvider(lockIssueProvider);
      migrationResult = runPrismaMigrateDeploy();
    }
  }

  if (migrationResult.status !== 0) {
    console.error('[startup] Prisma migration failed:', migrationResult.output || 'unknown');
    process.exit(migrationResult.status || 1);
  }
}

const server = run('node', ['dist/main']);
process.exit(server.status || 0);
