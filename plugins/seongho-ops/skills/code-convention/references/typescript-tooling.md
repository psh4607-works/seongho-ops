# TS·TSX 수정 전 로컬 도구 설정

1. **설정과 의존성** — `ts` 모드의 workspace·패키지 요약에서 확인된 공용 설정을 재사용한다. 미발견 항목의 대체 설정까지 확인한 뒤 필요한 도구는 기존 패키지 매니저로 설정을 소유한 패키지의 devDependencies에 설치한다. 예를 들어 pnpm 모노레포의 루트 공용 도구는 `pnpm add -Dw <패키지>`, 단일 패키지는 `pnpm add -D <패키지>`로 추가한다. eslint, prettier, lint-staged와 실제 설정에서 import하는 typescript-eslint, @stylistic/eslint-plugin, 프레임워크 프리셋의 기존 버전과 peer 범위를 확인하고 lockfile도 함께 갱신한다.
2. **Prettier** — 기존 스타일을 우선한다. 새 설정은 `.prettierrc.json`에 printWidth 100, tabWidth 2, semi true, singleQuote false, trailingComma all, endOfLine lf를 기본으로 둔다. `.prettierignore`에 해당 프로젝트의 빌드 결과, 생성 파일, lockfile, 원본 보존 대상 외부 배포물을 반영한다.
3. **ESLint** — flat config 프로젝트는 `eslint.config.mjs`에 대상 확장자와 ignore를 정의한다. 공통 가독성 규칙은 `eslint-spacing.config.mjs`로 분리해 루트와 앱별 설정에서 공유하고 기존 TS·프레임워크 프리셋을 유지한다. 기본 규칙은 제어문 중괄호(curly: all), 선언당 변수 하나(one-var: never), 함수·클래스·export와 제어문·return·throw 앞의 빈 줄, 메서드 사이의 빈 줄이다. 연속 변수 선언과 메서드 오버로드는 한 묶음으로 허용한다. 빈 줄은 @stylistic 규칙으로 설정한다.
4. **VS Code** — `.vscode/extensions.json`의 기존 추천에 esbenp.prettier-vscode와 dbaeumer.vscode-eslint를 병합한다. `.vscode/settings.json`에는 대상 언어의 Prettier 기본 포매터와 formatOnSave, prettier.requireConfig, 명시적 저장 시 source.fixAll.eslint를 설정한다. 모노레포는 eslint.workingDirectories를 실제 패키지 경로에 맞춘다.
5. **pre-commit** — `.lintstagedrc.json` 또는 기존 설정에서 staged TS·TSX에 해당 패키지의 ESLint --fix 후 Prettier --write를 순서대로 실행한다. 루트·앱 glob이 같은 파일을 동시에 수정하지 않게 한다. Git이 사용하는 hook과 core.hooksPath를 확인해 기존 확장 지점에 연결한다. 새 로컬 hook 설치가 필요하면 prepare의 기존 동작을 보존하고 linked worktree와 재설치를 고려한다. 공용 hook의 위임이 확인되지 않으면 자동 실행 여부를 미확인으로 기록한다.
6. **로컬 검증** — 프로젝트 명령으로 lint, lint:fix, format, format:check, format:staged에 해당하는 동작을 제공한다. 대표 TS·TSX 파일에 ESLint --print-config로 규칙을 확인하고 수정 대상에 lint와 prettier --check를 실행한다. 새 설정은 임시 샘플에서 자동 수정 후 두 검사가 함께 통과하는지 확인한다. hook을 추가·수정했다면 격리된 Git 환경에서 staged 파일만 처리하고 기존 검사도 실행하는지 검증한다. 기능 변경은 영향받는 패키지의 typecheck와 관련 테스트까지 실행한다.

## Knip 미사용 코드 검사

- `ts` 모드에서 Knip 항목이 미발견이면 사용자 정의 실행 래퍼와 설정 경로를 확인한다. 실제로 빠진 경우 저장소의 Node.js·TypeScript와 호환되는 Knip을 devDependencies에 설치하고 lockfile을 갱신한다. 루트 `package.json`에 `"knip": "knip"` 실행 명령을 두거나 기존 명령을 재사용한다.
- 저장소에 `knip.json` 또는 기존 Knip 설정을 유지한다. 모노레포는 루트에서 실행하고 workspace별로 자동 탐지에서 빠진 CLI·워커·동적 진입점과 소스 범위를 보완한다. 모든 소스 파일을 entry로 지정하면 미사용 파일을 찾을 수 없다.
- 도입 시와 수정 후 프로젝트의 Knip 명령을 실행해 미사용 파일·export·의존성을 확인한다. 결과에는 실행한 명령과 종료 상태를 남기고, 실행하지 못했으면 이유를 적는다. 정적 점검의 `notDetected: []`도 실행 전에는 `not-run`이다. 최초 결과와 비교해 작업 중 생긴 문제를 처리하고, 기존 발견은 요약한다. 삭제나 ignore 추가 전에는 호출 스크립트, 동적 import, 외부 소비자를 확인한다.
