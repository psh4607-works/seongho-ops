import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { checkTypescript } from './typescript.mjs';
import { checkEditor } from './editor.mjs';
import { summarize } from './summary.mjs';
import { checkNest } from './nest.mjs';

const nestSections = ['nest-openapi', 'nest-logging', 'nest-env'];
const help = 'node check-project.mjs <git-repo> [project|ts|nest-openapi|nest-logging|nest-env] [package-or-file relative to repo]';
function audit([repo, section = 'project', target, ...extra]) {
  if (!repo || extra.length || !['project', 'ts', ...nestSections].includes(section)) throw Error(help);
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const root = git('rev-parse', '--show-toplevel').trimEnd();
  if (fs.realpathSync(repo) !== fs.realpathSync(root)) throw Error('Supply the Git working tree root.');
  const canonicalRoot = fs.realpathSync.native(root);
  const relative = file => path.relative(root, path.resolve(root, file));
  const inside = (file, dir) => dir === '.' || file === dir || file.startsWith(dir + '/');
  const skipped = /(?:^|\/)(?:node_modules|dist|\.next|build|coverage|vendor|archive|_workspace|\.git)(?:\/|$)/;
  const monitor = git('config', '--get', '--default', 'false', 'core.fsmonitor').trim().toLowerCase();
  if (!['false', 'no', 'off', '0'].includes(monitor)) {
    throw Error('Static inspection unavailable with core.fsmonitor enabled: git ls-files may invoke a monitor.');
  }
  const files = [...new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0'))]
    .filter(f => f && !skipped.test(f) && fs.lstatSync(path.join(root, f), { throwIfNoEntry: false })?.isFile() && fs.realpathSync.native(path.join(root, f)) === path.join(canonicalRoot, f)).sort();
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  const packages = files.filter(f => path.basename(f) === 'package.json').map(f => {
    let manifest;
    try {
      manifest = JSON.parse(read(f).replace(/^\uFEFF/, ''));
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw Error();
    } catch { throw Error('Cannot read package manifest: ' + f); }
    return { dir: path.dirname(f), manifest, deps: { ...manifest.devDependencies, ...manifest.peerDependencies, ...manifest.dependencies } };
  });
  // A one-character package directory must take precedence over the root ('.').
  packages.sort((a, b) => Number(a.dir === '.') - Number(b.dir === '.') || b.dir.length - a.dir.length);
  const owner = f => packages.find(p => inside(f, p.dir));
  let selected;
  if (target) {
    const f = relative(target) || '.';
    if (f === '..' || f.startsWith('../') || !fs.existsSync(path.join(root, f))) throw Error('Unknown or external target: ' + target);
    if (fs.realpathSync(path.join(root, f)) !== path.join(fs.realpathSync(root), f)) throw Error('Symlink target: ' + target);
    selected = owner(f);
    if (!selected) throw Error('No package owns target: ' + target);
  }
  const hook = git('rev-parse', '--path-format=absolute', '--git-path', 'hooks/pre-commit').trimEnd();
  let hookExecutable = false;
  try { fs.accessSync(hook, fs.constants.X_OK); hookExecutable = fs.statSync(hook).isFile(); } catch (err) {
    if (!['EACCES', 'ENOENT'].includes(err.code)) throw err;
  }
  const result = { root, section, inspection: 'static; target code and hooks were not executed', packages: [] };
  if (section === 'project' || section === 'ts') {
    const editor = files.filter(f => /^\.vscode\/(?:extensions|settings)\.json$/.test(f));
    const editorConfig = checkEditor(editor, read);
    result.workspace = {
      lockfiles: files.filter(f => /^(?:pnpm-lock\.yaml|yarn\.lock|package-lock\.json|bun\.lockb?)$/.test(f)),
      editor,
      editorConfig,
      editorSettingCandidates: Object.keys(editorConfig.settings).filter(key => editorConfig.settings[key]),
      repositoryHookFiles: files.filter(f => /(?:^|\/)\.husky\/pre-commit$|(?:^|\/)\.?lefthook(?:-local)?\.(?:ya?ml|toml|json)$/.test(f)),
      preCommit: { path: hook, executable: hookExecutable, invocation: 'unverified' },
    };
  }
  for (const pkg of packages) {
    if (selected && selected !== pkg) continue;
    const owned = files.filter(f => inside(f, pkg.dir) && owner(f) === pkg);
    const ancestors = packages.filter(p => inside(pkg.dir, p.dir));
    const declaresNest = p => Object.hasOwn(p.deps, '@nestjs/core') || Object.hasOwn(p.deps, '@nestjs/common');
    const entryFiles = owned.filter(f => /(?:^|\/)(?:main|bootstrap|app\.module)\.[cm]?[jt]s$/.test(f));
    const isNest = declaresNest(pkg) || (ancestors.some(declaresNest)
      && entryFiles.some(f => /(?:from\s*|require\(\s*)['"]@nestjs\/(?:core|common)['"]/.test(read(f))));
    const hasTs = (pkg.dir === '.' && packages.length > 1 && section === 'project') || isNest || owned.some(f => /\.[cm]?tsx?$|(?:^|\/)tsconfig(?:\.[^/]*)?\.json$/.test(f)) || !!pkg.deps.typescript;
    if (!hasTs || (nestSections.includes(section) && !isNest)) continue;
    const entry = { path: pkg.dir };
    if (section === 'project' || section === 'ts') {
      entry.ts = checkTypescript(ancestors, files);
    }
    if (isNest && section !== 'ts') {
      const sources = owned.filter(f => /\.[cm]?[jt]sx?$/.test(f) && !/(?:^|\/)(?:public|tests?|__tests__|fixtures|scripts|generated)\/|\.(?:spec|test|d)\.[cm]?[jt]sx?$/.test(f))
        .map(file => ({ file, text: read(file) }));
      const visibleDeps = Object.assign({}, ...ancestors.map(p => p.deps).reverse());
      for (const mode of section === 'project' ? nestSections : [section]) entry[mode] = checkNest(mode, sources, owned, visibleDeps);
    }
    result.packages.push(entry);
  }
  return {
    applicability: result.packages.length ? 'applicable' : 'no-matching-package',
    summary: summarize(result, packages.length > 1),
    ...result,
  };
}
try {
  if (process.argv.includes('--help')) console.log(help);
  else console.log(JSON.stringify(audit(process.argv.slice(2)), null, 2));
} catch (err) { console.error(err.message); process.exitCode = 1; }
