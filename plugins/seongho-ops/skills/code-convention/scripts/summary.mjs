// A static miss prompts inspection of custom conventions. It is not a failed run.
function row(scope, section, checks, needsReview, notRun) {
  const entries = Object.entries(checks);
  return {
    scope, section,
    detected: entries.filter(([, found]) => found).map(([key]) => key),
    notDetected: entries.filter(([, found]) => !found).map(([key]) => key),
    needsReview, notRun,
  };
}

function workspaceSummary(workspace, monorepo) {
  const { editorConfig, preCommit } = workspace;
  const checks = { lockfile: workspace.lockfiles.length, 'hook.executable': preCommit.executable };
  for (const [file, signals] of Object.entries({ settings: editorConfig.settings, extensions: editorConfig.extensions })) {
    if (editorConfig.invalid.includes('.vscode/' + file + '.json')) continue;
    for (const [key, found] of Object.entries(signals)) {
      if (editorConfig.mixed.includes(key)) continue;
      if (key !== 'eslintWorkingDirectories' || monorepo) checks['vscode.' + key] = found;
    }
  }
  const review = [...editorConfig.invalid.map(file => file.split('/').pop()), ...editorConfig.mixed];
  return row('.', 'workspace', checks, review.map(key => 'vscode.' + key), ['hook-dispatch']);
}

function typescriptSummary(scope, ts) {
  const checks = {};
  for (const tool of ['eslint', 'prettier', 'staged']) {
    checks[tool + '.dependency'] = ts[tool].declaredIn.length;
    checks[tool + '.config'] = ts[tool].config.length;
  }
  for (const field of ['devDependency', 'config', 'script']) checks['knip.' + field] = !ts.knip.notDetected.includes(field);
  checks['prettier.ignore'] = ts.prettierIgnore.length;
  checks['eslint.spacingFile'] = ts.spacingConfig.length;
  const commands = Object.values(ts.commands).flat();
  for (const command of ['lint', 'lint:fix', 'format', 'format:check', 'format:staged', 'typecheck', 'test']) {
    checks['script.' + command] = commands.includes(command);
  }
  return row(scope, 'ts', checks, [], ['effective-eslint', 'format', 'knip', 'typecheck', 'tests']);
}

export function summarize(report, monorepo) {
  const rows = [];
  if (report.workspace && report.packages.length) rows.push(workspaceSummary(report.workspace, monorepo));
  for (const pkg of report.packages) {
    const scope = pkg.path;
    if (pkg.ts) rows.push(typescriptSummary(scope, pkg.ts));
    const env = pkg['nest-env'];
    if (env) rows.push(row(scope, 'nest-env', {
      'config.dependency': env.configPackage,
      'config.registration': env.registration.length,
      'config.validationCandidate': env.validationCandidates.length,
    }, env.directReads.length > env.boundaryCandidates.length ? ['env.readsOutsideConfig'] : [], ['invalid-env-startup']));
    const logging = pkg['nest-logging'];
    if (logging) rows.push(row(scope, 'nest-logging', {
      'logger.usage': logging.loggerUsage.length,
    }, logging.bootstrapConsole.length ? ['bootstrap.console'] : [], ['failure-path-logging']));
    const api = pkg['nest-openapi'];
    if (api) rows.push(row(scope, 'nest-openapi', {
      'openapi.wiringCandidate': api.wiring.length,
      'openapi.sourceCandidate': api.wiring.length || api.documentCandidates.length,
    }, [], ['served-spec', 'routes-vs-spec']));
  }
  return rows;
}
