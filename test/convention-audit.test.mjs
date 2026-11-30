import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../plugins/seongho-ops/skills/code-convention/scripts/check-project.mjs', import.meta.url));
function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'convention-audit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  function put(file, content) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  return { root, run, put };
}
test('scopes checks to the owning package without executing repository config', (t) => {
  const { put, run } = fixture(t);
  put('package.json', '{}');
  put('apps/api/package.json', JSON.stringify({ dependencies: { '@nestjs/core': '*' } }));
  put('apps/api/src/main.ts', 'console.error(process.env.SECRET_KEY);');
  put('apps/web/package.json', '{}');
  put('apps/web/index.tsx', 'export default 1;');
  put('apps/web/eslint.config.mjs', 'throw new Error("must not execute");');
  const web = run('ts', 'apps/web/index.tsx');
  assert.equal(web.packages.length, 1);
  assert.deepEqual(web.packages[0].ts.eslint.config, ['apps/web/eslint.config.mjs']);
  const all = run('project');
  const api = all.packages.find(pkg => pkg.path === 'apps/api');
  assert.deepEqual(api.ts.eslint.config, []);
  assert.deepEqual(api['nest-env'].directReads, ['apps/api/src/main.ts:1']);
  assert.equal(api['nest-openapi'].coverage, 'unverified');
  assert.ok(!JSON.stringify(all).includes('SECRET_KEY'));
  assert.equal(run('nest-logging', 'apps/web').packages.length, 0);
});

test('handles empty, deleted, ignored, symlinked and invalid targets', t => {
  const { root, run, put } = fixture(t);
  assert.deepEqual(run().packages, []);
  put('package.json', '{}');
  put('src/main.ts', '');
  put('deleted/package.json', '{}');
  execFileSync('git', ['-C', root, 'add', 'deleted/package.json']);
  unlinkSync(path.join(root, 'deleted/package.json'));
  put('.gitignore', 'private/\n');
  put('private/package.json', 'invalid JSON');
  symlinkSync(tmpdir(), path.join(root, 'linked'));
  assert.equal(run().packages.length, 1);
  for (const args of [['ts', '../'], ['ts', 'linked'], ['ts', 'missing'], ['bogus']]) {
    assert.throws(() => run(...args));
  }
  put('bad/package.json', '{ "privateValue": UNQUOTED }');
  assert.throws(() => run(), err => err.stderr.includes('bad/package.json') && !err.stderr.includes('privateValue'));
});

test('finds shared configuration, boundary reads and validation near registration', t => {
  const { put, run } = fixture(t);
  put('package.json', JSON.stringify({ knip: {}, devDependencies: { knip: '*' }, scripts: { unused: 'knip' } }));
  put('.prettierrc', '{}');
  put('apps/api/package.json', JSON.stringify({ dependencies: { '@nestjs/core': '*' } }));
  put('apps/api/app.module.ts', 'ConfigModule.forRoot({\n validate: validateEnv,\n});');
  put('apps/api/config/env.ts', 'export const port = process.env.PORT;');
  put('apps/api/migration.ts', 'const options = {validate: false};');
  put('apps/api/tests/main.ts', 'console.error(process.env.KEY);');
  const [app] = run('project', 'apps/api').packages;
  assert.deepEqual(app.ts.prettier.config, ['.prettierrc']);
  assert.deepEqual(app.ts.knip.config, ['package.json#knip']);
  assert.deepEqual(app['nest-env'].validationCandidates, ['apps/api/app.module.ts:2']);
  assert.deepEqual(app['nest-env'].boundaryCandidates, ['apps/api/config/env.ts:1']);
  assert.deepEqual(app['nest-logging'].bootstrapConsole, []);
});

test('compares independent method/path lists in both directions and rejects incomplete inputs', t => {
  const { root, put } = fixture(t);
  const compare = path.join(path.dirname(cli), 'compare-openapi.mjs');
  const run = () => execFileSync(process.execPath, [compare, 'routes.json', 'spec.json'], { cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });
  put('spec.json', JSON.stringify({ openapi: '3.1.0', paths: { '/items/{itemId}': { get: {}, parameters: [] }, '/old': { delete: {} } } }));
  put('routes.json', JSON.stringify([{ method: 'GET', path: '/items/:id' }, { method: 'POST', path: '/items' }]));
  assert.throws(run, err => {
    const diff = JSON.parse(err.stdout);
    assert.deepEqual(diff.undocumented, ['POST /items']);
    assert.deepEqual(diff.stale, ['DELETE /old']);
    return err.status === 1;
  });
  put('routes.json', JSON.stringify([{ method: 'GET', path: '/items/:id' }, { method: 'DELETE', path: '/old' }]));
  assert.equal(JSON.parse(run()).matched, 2);
  put('spec.json', '{"openapi":"3.0.0","paths":{"/items/{id}:cancel":{"post":{}}}}');
  put('routes.json', '[{"method":"POST","path":"/items/:itemId:cancel"}]');
  assert.equal(JSON.parse(run()).matched, 1);
  put('routes.json', '[]');
  assert.throws(run, err => err.status === 2);
});

test('handles linked worktrees, a one-character package, tracked files and package metadata with a BOM', t => {
  const { root } = fixture(t);
  const help = spawnSync('git', ['-C', root, 'worktree', 'add', '-h'], { encoding: 'utf8' });
  if (!(help.stdout + help.stderr).includes('--orphan')) return t.skip('Fixture requires git worktree add --orphan');
  const parent = mkdtempSync(path.join(tmpdir(), 'linked-audit-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const linked = path.join(parent, 'with space');
  execFileSync('git', ['-C', root, 'worktree', 'add', '--orphan', '-b', 'audit-fixture', '-q', linked]);
  mkdirSync(path.join(linked, 'a'));
  writeFileSync(path.join(linked, 'package.json'), '{}');
  writeFileSync(path.join(linked, 'a/package.json'), '\uFEFF{"dependencies":{"@nestjs/core":"*"}}');
  writeFileSync(path.join(linked, 'a/main.ts'), 'console.warn("boot");');
  execFileSync('git', ['-C', linked, 'add', '.']);
  const report = JSON.parse(execFileSync(process.execPath, [cli, linked, 'nest-logging', 'a/main.ts']));
  assert.deepEqual(report.packages[0]['nest-logging'].bootstrapConsole, ['a/main.ts:1']);
});

test('recognizes an app that imports Nest with dependencies declared at workspace root', t => {
  const { put, run } = fixture(t);
  put('package.json', JSON.stringify({ dependencies: { '@nestjs/core': '*', '@nestjs/config': '*', '@nestjs/swagger': '*', pino: '*' } }));
  put('a/package.json', '{}');
  put('a/src/main.ts', 'import { NestFactory } from "@nestjs/core";');
  const [app] = run('project', 'a').packages;
  assert.equal(app['nest-openapi'].swaggerPackage, true);
  assert.equal(app['nest-env'].configPackage, true);
  assert.deepEqual(app['nest-logging'].loggerPackages, ['pino']);
});

test('rejects unresolved OpenAPI refs, non-JSON, malformed operations and adapter-only patterns', t => {
  const { root, put } = fixture(t);
  const compare = path.join(path.dirname(cli), 'compare-openapi.mjs');
  const run = () => execFileSync(process.execPath, [compare, 'routes.json', 'spec.json'], { cwd: root, stdio: 'pipe' });
  put('routes.json', '[{"method":"GET","path":"/items"}]');
  for (const content of ['invalid', '{}', '{"openapi":"3.0.0","paths":{"/items":{"$ref":"another.json"}}}',
    '{"openapi":"3.0.0","paths":{"/items/{id}":{},"/items/{other}":{}}}',
    '{"openapi":"3.0.0","paths":{"/items":{"post":false}}}']) {
    put('spec.json', content);
    assert.throws(run, err => err.status === 2);
  }
  put('spec.json', '{"openapi":"3.0.0","paths":{}}');
  for (const pattern of ['/items/:id?', '/items/:from-:to', '/items/:from.:to', '/items/:id-suffix']) {
    put('routes.json', JSON.stringify([{ method: 'GET', path: pattern }]));
    assert.throws(run, err => err.status === 2);
  }
});

test('reports Knip setup and execution separately for project and TS audits', t => {
  const { put, run } = fixture(t);
  put('ui/package.json', '{}');
  put('ui/index.tsx', 'export default 1;');
  put('package.json', JSON.stringify({ scripts: { lint: 'echo knip' } }));
  const inspect = mode => run(mode, 'ui/index.tsx').packages[0].ts.knip;
  assert.deepEqual(inspect('ts').notDetected, ['devDependency', 'config', 'script']);
  put('knip.json', '{}');
  put('package.json', JSON.stringify({
    devDependencies: { knip: '*' }, scripts: { unused: 'pnpm exec knip --production' },
  }));
  for (const mode of ['project', 'ts']) {
    const knip = inspect(mode);
    assert.deepEqual(knip.notDetected, []);
    assert.deepEqual(knip.scripts, [{ directory: '.', name: 'unused' }]);
    assert.equal(knip.execution, 'not-run');
  }
});

test('mode summaries list setup gaps, ambiguous settings and unexecuted checks separately', t => {
  const { put, run } = fixture(t);
  put('package.json', '{"dependencies":{"@nestjs/core":"*"}}');
  put('src/main.ts', 'console.error(process.env.SECRET);');
  put('.vscode/settings.json', '{ // "editor.formatOnSave": true\n "[python]": {"editor.formatOnSave":true},\n "prettier.requireConfig":true, }');
  put('.vscode/extensions.json', '{"unwantedRecommendations":["dbaeumer.vscode-eslint"],"recommendations":["esbenp.prettier-vscode",],}');
  const { summary } = run('project');
  const scope = key => summary.find(row => row.section === key);
  assert.ok(scope('workspace').notDetected.includes('vscode.formatOnSave'));
  assert.ok(scope('workspace').detected.includes('vscode.requirePrettierConfig'));
  assert.ok(scope('workspace').notDetected.includes('vscode.recommendEslint'));
  assert.ok(scope('ts').notDetected.includes('knip.script'));
  assert.ok(scope('ts').notRun.includes('knip'));
  assert.ok(scope('nest-env').notDetected.includes('config.registration'));
  assert.ok(scope('nest-env').needsReview.includes('env.readsOutsideConfig'));
  assert.ok(scope('nest-logging').needsReview.includes('bootstrap.console'));
  assert.ok(scope('nest-openapi').notRun.includes('routes-vs-spec'));
  put('.vscode/settings.json', '{ broken');
  const editor = run('ts').summary.find(row => row.section === 'workspace');
  assert.ok(editor.needsReview.includes('vscode.settings.json'));
  assert.ok(!editor.notDetected.includes('vscode.formatOnSave'));
  assert.deepEqual(run('nest-env').summary.map(row => row.section), ['nest-env']);
});

test('highlights mixed TS and TSX editor settings and marks non-Nest targets inapplicable', t => {
  const { put, run } = fixture(t);
  put('package.json', '{}');
  put('index.tsx', '');
  put('.vscode/settings.json', '{"editor.formatOnSave":true,"[typescriptreact]":{"editor.formatOnSave":false}}');
  const workspace = run('ts').summary.find(s => s.section === 'workspace');
  assert.ok(workspace.needsReview.includes('vscode.formatOnSave'));
  assert.ok(!workspace.detected.includes('vscode.formatOnSave'));
  assert.equal(run('nest-env').applicability, 'no-matching-package');
});

test('stops before listing files when a filesystem monitor is enabled', t => {
  const { root, run } = fixture(t);
  for (const value of ['./monitor', 'true']) {
    execFileSync('git', ['-C', root, 'config', 'core.fsmonitor', value]);
    assert.throws(() => run(), err => err.stderr.includes('core.fsmonitor'));
  }
});
