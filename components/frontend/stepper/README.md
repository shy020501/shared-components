# Stepper 0.1.0

조건부 단계를 표시하고 다음 화면으로 가기 전에 필요한 검증을 순서대로 실행한다. [시작 설정](examples/basic.tsx)은 가로 목록, [신청서](examples/extended.tsx)는 세로 목록과 직접 만든 탐색 화면을 사용한다. 호스트가 입력값을 보관하므로 돌아왔을 때 그대로 표시할 수 있다.

```tsx
import { useState } from "react";
import { Stepper } from "@shared-components/stepper";

export function Start() {
  const [name, setName] = useState("");
  const [done, setDone] = useState(false);
  return done ? <p>등록했습니다.</p> : (
    <Stepper
      steps={[
        { id: "name", label: "이름", revision: name, validate: () => !!name.trim() },
        { id: "review", label: "확인" },
      ]}
      renderStep={id => id === "name"
        ? <label>이름 <input value={name} onChange={e => setName(e.target.value)} /></label>
        : <strong>{name}</strong>}
      onComplete={() => setDone(true)}
    />
  );
}
```

빈 이름으로 ‘확인’을 눌러도 검증을 거친다. 실패하면 첫 단계의 오류에 초점이 간다. 이름을 넣고 ‘다음’을 누르면 진행률은 50%다. ‘이전’으로 돌아가면 0%가 되고, 다시 진행해 ‘완료’를 누르면 마지막 검증 후 한 번 통지한다.

## 설치

Node.js 24 이상, npm 11, 브라우저 DOM·AbortController와 ESM, TSX 및 CSS를 처리하는 번들러가 필요하다. React와 React DOM은 각각 `^19.0.0`인 호환 버전 한 쌍을 호스트에서 제공한다. 공개 이름과 서명은 [명세](component.yaml)에 있다.

- **소스 복사**가 기본이다. `src/` 전체를 CSS 및 선언 파일과 함께 예를 들어 `stepper/`에 복사한다. TypeScript와 번들러 모두 `@shared-components/stepper`를 `./stepper/index.ts`로 매핑하거나 해당 진입점을 상대 경로로 가져온다.
- **npm**은 이 디렉터리에서 `npm pack --offline --ignore-scripts`로 만든 tarball을 대조해 호스트에서 `npm install --ignore-scripts --strict-peer-deps ./shared-components-stepper-0.1.0.tgz`로 설치한다. 패키지의 TSX도 변환하고 번들 CSS를 페이지에 로드한다.

## 이동과 검증

`Stepper`와 `useStepper({ steps, onComplete })`는 같은 규칙을 쓴다. ID는 비공백 고유 문자열, label은 비공백 문자열이다. ID는 순번이나 번역에 따라 바꾸지 않는다. label이 같아도 된다. 잘못된 정적 입력은 렌더 단계에서 TypeError로 거부한다.

| 조작 | 결과 |
| --- | --- |
| 처음 | 첫 단계에서 시작한다. 빈 배열이면 currentId는 null이고 0%이며 이동과 완료가 불가능하다. |
| next() | 현재 단계를 검증해 다음으로 이동한다. 마지막이면 완료를 통지한다. |
| goTo(id) | 전진 시 출발부터 목적지 직전까지 순차 검증한다. 현재 또는 없는 ID에는 이동하지 않는다. |
| back(), 이전 ID로 goTo | 검증 없이 돌아간다. 도착한 단계부터 뒤의 통과 기록을 지운다. |
| reset() | 대기를 취소하고 완료 잠금·진행·오류를 지운다. 입력은 호스트가 따로 초기화한다. UI에서 새로 시작하려면 React key를 교체한다. |

세 이동 메서드는 실제 이동이나 완료 시에만 true로 이행하는 Promise를 반환한다. 도중 실패해도 앞에서 통과한 단계는 남고 결과는 false다. 첫 실패 단계에 머물며 `error`에 공통 안내가 들어간다. 예외 원문은 노출하지 않는다. 이동을 다시 시작하거나 단계 구성 변경·초기화 시 안내를 지운다. `pending` 동안 다른 이동 요청은 대기열 없이 거절한다.

`validate(signal)` 생략은 통과다. 동기 또는 비동기 반환값이 true여야 통과한다. false, 잘못된 반환값, throw와 Promise 거절은 실패다. 직접 건너뛰는 경우 아직 렌더하지 않은 단계를 검사할 수 있으므로 DOM 대신 호스트 데이터로 검사한다. 검증은 읽기 전용으로 작성하고 취소 가능한 작업에는 signal을 넘긴다.

- 호스트는 조건에 맞는 순서로 배열을 만든다. 입력이나 검증 의미가 바뀌면 **영향받는 첫 단계부터** 해당 단계의 `revision`을 바꾼다. 문자열 또는 유한수이며 기본은 숫자 0이다. 민감한 값 대신 변경 횟수를 쓸 수 있다. 객체·함수 참조나 label·messages만 바뀌면 진행 중 검증과 완료 기록은 유지한다.
- 새 구성이 반영되면 처음 달라진 (id, revision) 앞까지의 연속된 통과 기록만 남긴다. 현재 단계 삭제나 앞 단계 삽입 시 첫 미완료로 이동한다. `completedIds`는 통과 순서이며 `progress`는 그 개수를 현재 전체 수로 나눈 백분율이다.
- 마지막 미완료 단계를 제외하면 남은 단계는 모두 통과해 **100%**다. 이때 마지막에 머물고 `finished`는 false다. 명시적인 next에서 재검증 없이 완료한다. 호출 즉시 다른 이동을 막고 다음 마이크로태스크에서 연결과 요청이 여전히 유효할 때만 통지한다. 그 전에 구성 변경이나 초기화로 취소되면 false를 반환한다. `finished`는 완료 통지를 시도했음을 뜻한다. 이후 단계가 바뀌면 위치와 비율은 다시 계산하되 reset 전에는 이동·재통지하지 않는다.
- `onComplete(): void`는 통지다. 동기 예외가 나면 안전한 안내를 남기고 잠금을 유지한다. 저장 성공 여부는 호스트가 관리한다. 비동기 저장은 호스트에서 거절 처리와 중복 방지, 복구와 새 화면 초점을 맡는다.

### Hook의 연결 시점

사용자 이벤트에서 이동하는 것이 기본이다. 이미 연결된 화면에서는 하위 컴포넌트의 layout effect나 이전에 보관한 메서드도 최신 구성을 사용한다. 렌더 중에는 호출하지 않는다.

첫 표시나 재표시 때 하위 컴포넌트의 layout effect는 Hook 소유자보다 먼저 실행될 수 있다. 소유자의 layout effect가 연결되기 전이나 해제된 동안에는 이동이 false로 끝나고 reset은 무시된다. React Activity로 화면을 숨겨 연결이 끊기면 진행 중인 검증도 취소한다. 숨김 중에도 구성이 바뀔 수 있으므로 같은 순간에 다시 표시해도 이전 요청을 실행하지 않는다.

연결 직후 특정 단계로 이동해야 한다면 같은 컴포넌트에서 `useStepper` 다음에 `useLayoutEffect`를 둔다. 아래 예에서 `review` 앞의 단계도 검증한다. 효과는 재연결 때 다시 실행될 수 있다.

```tsx
const wizard = useStepper({ steps, onComplete });
useLayoutEffect(() => {
  void wizard.goTo("review");
}, []);
```

## 화면 선택과 접근성

기본 UI는 `orientation="horizontal"`이다. 단계 버튼을 한 줄에 놓고 공간이 부족하면 줄을 바꾼다. `vertical`은 왼쪽 세로 목록과 오른쪽 본문을 사용하며 뷰포트가 36rem 이하면 세로 목록 아래에 본문을 둔다. 루트에 `className`을 추가할 수 있다. 기본 추가 클래스는 없다.

```tsx
import { Stepper, type StepperProps } from "@shared-components/stepper";

export function ApplicationSteps(props: StepperProps) {
  return <Stepper {...props} orientation="vertical" className="application"
    renderLabel={(step, current, passed) =>
      <strong style={{ textDecoration: current ? "underline" : "none", fontWeight: passed ? 500 : 700 }}>
        {step.label}
      </strong>} />;
}
```

```css
.application {
  --sc-stepper-accent: #334455;
  --sc-stepper-gap: 11px;
}
```

| 공개 변수 | 기본값 | 적용 범위 |
| --- | --- | --- |
| `--sc-stepper-accent` | `#164e78` | 현재 단계와 다음·완료 버튼 배경, 진행 막대 강조색, 초점 외곽선 |
| `--sc-stepper-gap` | `1rem` | 루트 안쪽 여백, 목록과 본문 간격, 이전·다음 영역 위 여백 |

기본 배경은 흰색이다. 호스트는 흰 글자와 배경 양쪽에 대비되는 색, 음수가 아닌 길이를 지정한다. 제공하는 영역 안의 스타일만 사용하며 호스트 본문의 크기, 대비와 번역은 호스트가 관리한다.

- `renderStep(id)`는 현재 ID의 ReactNode를 반환한다. 다른 단계로 가면 이전 본문을 해제한다. 호스트는 제어 입력과 레이블, 본문 내부의 키보드 동작·오류 설명, 통신 정리를 맡는다. 같은 ID에서 단순 편집 시 입력 초점을 유지한다.
- 선택적 `renderLabel(step, current, completed)`은 기본 label 자리의 비대화형 ReactNode를 반환한다. label을 화면에 유지하고 링크나 버튼을 중첩하지 않는다. 번호 또는 체크 표시와 버튼 자체는 Stepper가 그린다. 접근 가능한 이름은 번호와 화면에 렌더한 문구, 통과 시 completed 문구로 구성한다. 슬롯에는 읽을 수 있는 단계 이름을 포함하고 상태를 꾸밀 때는 중복 문구를 피한다. null이나 undefined를 반환하면 label을 쓴다.
- Stepper가 순서 목록, 현재 버튼의 `aria-current="step"`, 진행 막대와 상태 안내, 검증 중 비활성화, Tab·Shift+Tab 및 Enter·Space 조작을 제공한다. 처음에는 초점을 빼앗지 않는다. 단계 이동 시 제목, 실패 시 경고로 이동한다. 경고가 사라져 초점을 잃으면 현재 단계 제목으로 돌려보내고, 입력이나 다른 요소로 옮긴 초점은 유지한다. 마운트된 문서의 초점 범위를 사용하므로 iframe에서도 동작한다. 완료하면서 호스트가 다른 요소로 옮긴 초점은 유지한다. 주입한 입력의 키 입력이나 한글 조합을 가로채지 않는다.
- 전체 구조를 바꾸려면 [DirectView](examples/extended.tsx)처럼 Hook 결과를 사용한다. `useStepper`는 마크업·ref·이벤트를 자동 연결하지 않는다. 호스트가 현재 ID와 통과 상태, 제목·경고 초점, 진행률·대기 안내, 버튼 이름·비활성화·키보드 대체 조작을 직접 제공한다. 예제 신청서에는 항상 첫 단계가 있다. 빈 배열을 받는 호스트는 null도 처리한다.

### 문구와 접근 가능한 이름

`Stepper`와 `useStepper`에 `messages?: Partial<StepperMessages>`를 전달한다. 일부만 지정하면 나머지는 아래 기본값을 사용한다. 각 값은 공백만으로 구성되지 않은 문자열이어야 한다. 검증 중에도 번역을 바꿀 수 있으며 이미 표시된 오류도 새 문구로 바뀐다. Hook은 마지막 두 문구를 `error`로 돌려주며 직접 그린 버튼과 상태의 번역은 호스트가 적용한다.

| 키 | 한국어 기본값 | 용도 |
| --- | --- | --- |
| region, progress | 단계 진행, 진행률 | 영역과 진행 막대의 접근 가능한 이름 |
| back, next, finish | 이전, 다음, 완료 | 이동 버튼의 보이는 이름 |
| completed | 완료 | 통과한 단계 버튼의 접근 가능한 이름 뒤에 추가 |
| passed | 단계 통과 | 통과 수/총수에 바로 이어지는 문구 |
| pending, finished | 검증 중, 완료 통지됨 | 상태 안내 |
| empty | 단계가 없습니다 | 빈 화면 제목 |
| validationError | 입력 내용을 확인한 뒤 다시 시도하세요. | 검증 실패 |
| completionError | 완료 처리 중 오류가 발생했습니다. | 완료 콜백의 동기 예외 |

```tsx
<Stepper {...props} messages={{ back: "돌아가기", next: "계속", validationError: "필수 값을 확인하세요." }} />
```

영어처럼 수와 단어 사이에 공백이 필요하면 `passed: " steps passed"`로 지정한다. 호스트가 단계 label·본문과 문서의 언어도 맞춘다. 오류에는 예외 원문이나 민감한 값을 넣지 않는다.

## 비용과 한계

React 상태와 브라우저의 AbortController, 기본 button과 progress를 사용한다. 별도 런타임 의존성 없이 두 UI의 순차 검증·취소·재진입 규칙을 공유한다. React와 React DOM은 MIT이며 설치본의 라이선스 고지를 보존한다. 지원 기간을 가정하지 않고 호스트가 보안 공지와 잠금을 검토하고 업데이트 시 두 반입을 재검증한다. 폼 라이브러리, 저장소와 서버 연결을 요구하지 않는다.

단계 수 n에 따라 렌더마다 ID와 세대를 O(n)으로 대조하고 현재 배열·통과 기록을 O(n)으로 보관한다. 전진은 건너는 단계마다 최대 한 번 검사하며 느린 검증은 순서대로 기다린다. 전환은 한 번에 하나다. 구성 변경·reset·해제 시 signal을 중단하고 늦은 성공과 실패를 무시한다. 중단을 무시한 호스트 작업은 취소마다 하나씩 남아 자체 데이터와 Promise 참조를 종료까지 보관할 수 있다. 이미 발생한 외부 동작은 되돌리지 않는다. 호스트에서 시간 제한, 요청 중단과 서버 재검증을 제공한다. 자동 재시도나 영속 실행은 없다.

## 검증

저장소의 선택 ID 검사는 [명세](component.yaml)의 verification을 따른다. [배포 이력](RELEASES.md)에 재현 환경과 결과를 기록한다. 기본 예제의 verify()는 빈 입력 검증과 오류 초점을 검사한 뒤 시작 화면을 남긴다.

두 방식의 추가 시험은 각자 새 호스트에 위 방식으로 설치하고 `examples/*.tsx`, `tests/commit.tsx`와 `tests/browser.mjs`를 호스트 루트로 복사한다. 소스 방식에서는 `tsconfig.json`의 `compilerOptions.paths`에 앞의 매핑을 넣고 패키지 방식에서는 빈 객체를 쓴다. 예제의 검증용 호스트에만 아래 도구가 필요하다. 잠금과 전용 캐시를 준비하고 원본과 외부망을 차단해 설치부터 반복한다. POSIX 셸 예이며 CHROMIUM_PATH는 설치된 Chrome 실행 파일을 가리킨다.

```sh
npm install --ignore-scripts --save-exact react@19.3.1 react-dom@19.3.1
npm install --ignore-scripts --save-exact -D @types/react@19.3.3 @types/react-dom@19.3.0 typescript@6.0.3 esbuild@0.28.2 playwright-core@1.66.0
npm ci --offline --ignore-scripts --strict-peer-deps
npm ls --all
node_modules/.bin/tsc --strict --noEmit --noUncheckedSideEffectImports --target ES2022 --module ESNext --moduleResolution bundler --jsx react-jsx -p .
node_modules/.bin/esbuild basic.tsx extended.tsx commit.tsx --bundle --format=esm --jsx=automatic --minify --outdir=dist
CHROMIUM_PATH="$(command -v google-chrome)" node browser.mjs
```

브라우저 시험은 루프백 임의 포트에서 검증 세대 교체·단계 삽입·동일 세대 완료·자식 해제 중 완료 취소·Activity 숨김과 재표시·영어 iframe 오류 초점을 확인한다. 이어서 320px와 1280px로 시작 설정, 신청서, 직접 그린 신청서를 연다. 각 화면에서 같은 진행 순서와 완료 횟수 1을 확인하고 페이지와 브라우저, 서버를 닫는다.
