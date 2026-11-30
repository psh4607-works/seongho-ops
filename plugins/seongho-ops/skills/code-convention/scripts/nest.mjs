// Static candidates only. Return locations, never source text or environment values.
export function checkNest(section, sources, owned, deps) {
  function hits(pattern, subset = sources) {
    return subset.flatMap(({ file, text }) => text.split(/\r?\n/).flatMap((line, i) =>
      !/^\s*(?:\/\/|\/\*|\*)/.test(line) && pattern.test(line) ? [file + ':' + (i + 1)] : []));
  }
  if (section === 'nest-env') {
    const registrationFiles = sources.filter(source => /\bConfigModule\s*\.\s*forRoot\s*\(/.test(source.text));
    const directReads = hits(/\bprocess\s*(?:(?:\?\.|\.)\s*env\b|\[\s*['"]env['"]\s*\])/);
    return {
      configPackage: Object.hasOwn(deps, '@nestjs/config'),
      registration: hits(/\bConfigModule\s*\.\s*forRoot\s*\(/),
      validationCandidates: hits(/\b(?:validationSchema\s*:|validate\s*[:,}])/, registrationFiles),
      directReads,
      boundaryCandidates: directReads.filter(location => /(?:^|\/)(?:config\/|[^/]*config[^/]*\.[cm]?[jt]s:)/.test(location)),
      startup: 'unverified',
    };
  }
  if (section === 'nest-logging') return {
    loggerPackages: Object.keys(deps).filter(name => /(?:winston|pino)/.test(name)),
    loggerUsage: hits(/\b(?:new\s+(?:Logger|ConsoleLogger)|useLogger|WinstonModule|LoggerModule|PinoLogger)\b/),
    bootstrapConsole: hits(/\bconsole\s*\.\s*(?:error|warn|log|info|debug)\s*\(/,
      sources.filter(s => /(?:^|\/)(?:main|bootstrap)(?:\.[\w-]+)?\.[cm]?[jt]s$/.test(s.file) || /\bNestFactory\s*\./.test(s.text))),
    failurePath: 'unverified',
  };
  return {
    swaggerPackage: Object.hasOwn(deps, '@nestjs/swagger'),
    wiring: hits(/\b(?:SwaggerModule\s*\.\s*(?:setup|createDocument)|createOpenApiDocument)\b/),
    documentCandidates: owned.filter(f => /(?:^|\/)(?:openapi|swagger)(?:\/.*|[^/]*\.(?:json|ya?ml))$/i.test(f) && /\.(?:json|ya?ml)$/i.test(f)),
    httpDecoratorCandidates: hits(/@(?:Get|Post|Put|Patch|Delete|Options|Head|All)\s*\(/),
    testCandidates: owned.filter(f => /(?:openapi|swagger)/i.test(f) && /(?:\.(?:spec|test)\.|\/(?:tests?|__tests__)\/)/.test(f)),
    coverage: 'unverified',
  };
}
