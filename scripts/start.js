#!/usr/bin/env node

const { readFileSync, writeFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const prismaBinary = './node_modules/.bin/prisma';
const scriptDir = __dirname;
const schemaPath = join(scriptDir, '..', 'prisma', 'schema.prisma');
const migrationLockPath = join(scriptDir, '..', 'prisma', 'migrations', 'migration_lock.toml');
const prismaSchemaArg = ['--schema', schemaPath];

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

function extractMigrationLockProvider() {
  if (!existsSync(migrationLockPath)) {
    return null;
  }

  const lockContent = readFileSync(migrationLockPath, 'utf8');
  const match = lockContent.match(/provider\s*=\s*"(.*?)"/m);
  return match?.[1] || null;
}

function repairMigrationLockProvider(expectedProvider) {
  if (!expectedProvider) {
    return;
  }

  const current = extractMigrationLockProvider();
  if (current === expectedProvider) {
    return;
  }

  writeFileSync(migrationLockPath, `provider = "${expectedProvider}"\n`, 'utf8');
  console.log(`[startup] Rewrote migration_lock provider from "${current || '<missing>'}" to "${expectedProvider}".`);
}

function isProviderMismatchError(output) {
  return /PROVIDER NOT FOUND/i.test(output) || /migration_lock.toml.*provider/i.test(output);
}

function runPrismaMigrateDeploy() {
  return run(prismaBinary, ['migrate', 'deploy', ...prismaSchemaArg], { captureOutput: true });
}

function runPrismaDbPush() {
  return run(prismaBinary, ['db', 'push', '--skip-generate', ...prismaSchemaArg], { captureOutput: true });
}

function logMigrationState(expectedProvider) {
  const currentProvider = extractMigrationLockProvider();
  console.log(
    `[startup] Migration diagnostics: schema=${expectedProvider || '<unknown>'} lock=${currentProvider || '<missing>'}`,
  );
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

syncEnvValues();

if (process.env.NODE_ENV !== 'test') {
  const schemaProvider = extractSchemaProvider();
  logMigrationState(schemaProvider);
  repairMigrationLockProvider(schemaProvider);

  let migrationResult = runPrismaMigrateDeploy();
  if (migrationResult.status !== 0 && isProviderMismatchError(migrationResult.output)) {
    repairMigrationLockProvider(schemaProvider);
    migrationResult = runPrismaMigrateDeploy();
    if (migrationResult.status !== 0 && isProviderMismatchError(migrationResult.output)) {
      console.warn(
        '[startup] migrate deploy still reports provider mismatch, trying db push recovery path.',
      );
      const pushResult = runPrismaDbPush();
      if (pushResult.status !== 0) {
        console.error('[startup] prisma db push failed after migration provider repair:', pushResult.output || 'unknown');
        process.exit(pushResult.status || 1);
      }
      console.log('[startup] prisma db push recovery completed');
      migrationResult = { status: 0, output: '' };
    }
  }

  if (migrationResult.status !== 0) {
    console.error('[startup] Prisma migration failed:', migrationResult.output || 'unknown');
    process.exit(migrationResult.status || 1);
  }
}

const server = run('node', ['dist/main']);
process.exit(server.status || 0);
