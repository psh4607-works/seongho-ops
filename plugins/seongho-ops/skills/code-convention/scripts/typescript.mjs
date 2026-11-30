// Report configuration evidence without importing potentially executable config files.
import path from 'node:path';

export function checkTypescript(ancestors, files) {
  const configs = (pattern, field) => ancestors.flatMap(({ dir, manifest }) => {
    const sources = files.filter(f => path.posix.dirname(f) === dir && pattern.test(path.posix.basename(f)));
    if (field && Object.hasOwn(manifest, field)) sources.push(path.posix.join(dir, 'package.json') + '#' + field);
    return sources;
  });
  function tool(name, pattern, field) {
    const declaredIn = ancestors.filter(({ deps }) => Object.hasOwn(deps, name)).map(p => p.dir);
    const config = configs(pattern, field);
    const review = [];
    if (!declaredIn.length) review.push('check dependency declaration');
    if (!config.length) review.push('check defaults, custom paths or missing configuration');
    return { declaredIn, config, review };
  }
  const knip = tool('knip', /^\.?knip(?:\.config)?\.(?:jsonc?|[cm]?[jt]s)$/, 'knip');
  knip.devDependencyIn = ancestors.filter(p => Object.hasOwn(p.manifest.devDependencies ?? {}, 'knip')).map(p => p.dir);
  // Limit detection to direct commands. A custom wrapper requires inspection before claiming it runs Knip.
  const invokesKnip = /^\s*(?:(?:pnpm(?:\s+exec)?|yarn(?:\s+exec)?|npm\s+exec(?:\s+--)?|npx|bunx)\s+)?knip(?:\s|$)/;
  knip.scripts = ancestors.flatMap(p => Object.entries(p.manifest.scripts ?? {})
    .filter(([, command]) => invokesKnip.test(command))
    .map(([name]) => ({ directory: p.dir, name })));
  knip.notDetected = [];
  if (!knip.devDependencyIn.length) knip.notDetected.push('devDependency');
  if (!knip.config.length) knip.notDetected.push('config');
  if (!knip.scripts.length) knip.notDetected.push('script');
  knip.execution = 'not-run';
  return {
    eslint: tool('eslint', /^(eslint\.config\.[cm]?[jt]s|\.eslintrc(?:\.(?:[cm]?js|json|ya?ml))?)$/, 'eslintConfig'),
    prettier: tool('prettier', /^(?:prettier\.config\.[cm]?[jt]s|\.prettierrc(?:\.(?:[cm]?[jt]s|json5?|ya?ml|toml))?)$/, 'prettier'),
    spacingConfig: configs(/^eslint-spacing\.config\.[cm]?[jt]s$/),
    prettierIgnore: configs(/^\.prettierignore$/),
    knip,
    staged: tool('lint-staged', /^(?:lint-staged\.config\.[cm]?[jt]s|\.lintstagedrc(?:\.(?:json|ya?ml|[cm]?[jt]s))?)$/, 'lint-staged'),
    commands: Object.fromEntries(ancestors.map(p => [p.dir, Object.keys(p.manifest.scripts ?? {}).filter(name =>
      /^(?:lint|format|knip|typecheck|type-check|test)(?:$|:)/.test(name) || /\bknip\b/.test(p.manifest.scripts[name]))])),
  };
}
