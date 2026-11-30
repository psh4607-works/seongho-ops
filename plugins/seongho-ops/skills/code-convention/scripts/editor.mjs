// VS Code accepts comments and trailing commas. Preserve strings in both passes.
function readObject(file, files, read, invalid) {
  if (!files.includes(file)) return {};
  const strings = /"(?:\\[\s\S]|[^"\\])*"/g;
  const text = read(file).replace(/^\uFEFF/, '');
  try {
    const clean = text.replace(new RegExp(strings.source + '|//[^\\r\\n]*|/\\*[\\s\\S]*?\\*/', 'g'),
      token => token.startsWith('"') ? token : ' ');
    const json = clean.replace(new RegExp(strings.source + '|,(?=\\s*[}\\]])', 'g'),
      token => token === ',' ? '' : token);
    const obj = JSON.parse(json);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error();
    return obj;
  } catch { invalid.push(file); return {}; }
}

export function checkEditor(files, read) {
  const invalid = [];
  const settings = readObject('.vscode/settings.json', files, read, invalid);
  const extensions = readObject('.vscode/extensions.json', files, read, invalid);
  const languages = ['typescript', 'typescriptreact'];
  function values(language, key, nestedKey) {
    const options = Object.entries(settings)
      .filter(([scope, obj]) => scope.includes('[' + language + ']') && obj && Object.hasOwn(obj, key))
      .map(([, obj]) => obj[key]);
    // A nested code action can inherit the workspace value from a different scope.
    if (nestedKey) {
      const nested = options.filter(obj => obj && Object.hasOwn(obj, nestedKey)).map(obj => obj[nestedKey]);
      return nested.length ? nested : [settings[key]?.[nestedKey]];
    }
    return options.length ? options : [settings[key]];
  }
  const mixed = [];
  function signal(name, key, expected, nestedKey) {
    const matches = languages.flatMap(language => values(language, key, nestedKey)).map(v => expected.includes(v));
    if (matches.some(Boolean) && !matches.every(Boolean)) mixed.push(name);
    return matches.every(Boolean);
  }
  const recommendations = Array.isArray(extensions.recommendations) ? extensions.recommendations : [];
  return {
    invalid, mixed,
    settings: {
      formatOnSave: signal('formatOnSave', 'editor.formatOnSave', [true]),
      prettierFormatter: signal('prettierFormatter', 'editor.defaultFormatter', ['esbenp.prettier-vscode']),
      eslintFixOnSave: signal('eslintFixOnSave', 'editor.codeActionsOnSave', [true, 'always', 'explicit'], 'source.fixAll.eslint'),
      requirePrettierConfig: signal('requirePrettierConfig', 'prettier.requireConfig', [true]),
      eslintWorkingDirectories: Array.isArray(settings['eslint.workingDirectories']) && settings['eslint.workingDirectories'].length > 0,
    },
    extensions: {
      recommendPrettier: recommendations.includes('esbenp.prettier-vscode'),
      recommendEslint: recommendations.includes('dbaeumer.vscode-eslint'),
    },
  };
}
