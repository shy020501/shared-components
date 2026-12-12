# React Web 시작 예제

`sample`은 클릭 횟수를 보관하는 버튼이다. `Counter({ label }: CounterProps)`는 문자열 이름을 받고 0부터 시작한다. 마운트가 끝나면 상태가 사라진다. React Web과 CSS를 지원하는 브라우저에서 실행하며 외부 서비스·비밀·영속 저장소를 사용하지 않는다. CSS와 SVG를 포함해 호스트가 번들링한다.

## 개발 환경에서 재현

깨끗한 저장소 루트에서 아래 명령으로 미등록 예제를 검증한다. 임시 사본은 원본 저장소 밖에 둔다. Python 검증 도구와 Linux bubblewrap, Node.js 24, npm 11, Chromium 또는 Google Chrome이 필요하다.

```sh
repo=$(mktemp -d)
mkdir -p "$repo/components/frontend"
cp -R templates/component/react "$repo/components/frontend/sample"
printf 'schema_version: 1\ncomponents: []\n' > "$repo/registry.yaml"
python scripts/validate_registry.py "$repo" --component sample
python scripts/verify_components.py --root "$repo" --component sample
python scripts/verify_portability.py --root "$repo" --component sample
```

타입 검사, Vitest, 브라우저에서 `Count 1`과 CSS·이미지 확인이 통과해야 한다. 두 번째 실행기는 npm 설치와 소스 복사를 각각 검증한다. `src/counter.css.d.ts`는 `counter.css`에만 적용된다. CSS 파일명을 바꿀 때 선언 파일도 함께 바꾼다. 전역 `*.css` 선언은 소비자의 누락된 스타일 import까지 숨긴다. TypeScript에서 `noUncheckedSideEffectImports`를 켜고 예제에 존재하지 않는 `import "./missing-host.css";`를 추가하면 TS2882가 발생해야 한다.

## 새 항목으로 바꾸기

[UI와 호스트의 역할](../../../docs/development/ARCHITECTURE.md#ui와-호스트의-역할)을 먼저 정한다. 예를 들어 이 버튼은 호스트가 `label`을 지정하고 버튼이 횟수를 관리한다. 이름만 바꾸려면 이 Props로 충분하다. 내부 `.sc-counter`를 호스트가 직접 덮어쓸 필요가 없다.

1. 이 디렉터리를 `components/frontend/<id>/`로 복사한다. Metadata와 package.json의 ID·이름·버전을 맞춘다. 예제와 테스트의 공개 import도 변경한다.
2. `src/`와 `tests/`, `examples/`의 내용을 교체한다. 제네릭을 포함한 공개 props 타입도 `src/index.ts`에서 내보낸다. 호스트는 React 및 React DOM 19 계열을 한 번 제공한다. 자체 타입 선언과 CSS·자산은 src에 함께 둔다.
3. `public_api`에 [공개 규칙](../../../docs/development/COMPONENT_SPEC.md#react-web-패키지)을 적용한다. 이름이 `Props`로 끝나거나 서명이 `type` 또는 `interface`와 공백으로 시작하면 타입 전용이다. 컴포넌트는 대문자, 함수·훅·상수 등 보조 값은 소문자로 시작한다. 컴포넌트는 `export { Counter }`처럼 값을 내보내고, 타입은 `export type { CounterProps }`처럼 타입 위치에 쓸 수 있는 선언을 내보낸다. 예제에서 타입 주석과 JSX를 사용하고, 공개 함수·훅을 추가하면 해당 API를 실제로 호출해 검증한다.
4. Component 디렉터리에서 `npm install --package-lock-only --ignore-scripts`로 잠금을 갱신한다. 루트에서 위 세 명령의 임시 경로를 생략하고 실제 ID로 재검증한다.
5. [설계 검토](../../../docs/development/VALIDATION.md#설계-검토)에 따라 공개한 범위의 조작과 접근성을 검사한다. 이 안내를 [공통 양식](../../../templates/component/README.md)에 맞춘 해당 항목의 README로 교체한다.
