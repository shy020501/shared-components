# Feedback System

React Web에서 짧은 알림, 지속적인 안내, 사용자가 결정을 내려야 하는 대화상자와 로딩·빈 상태를 표시한다. 중요한 정보는 자동으로 사라지지 않도록 `Alert` 또는 `durationMs: 0`을 사용한다. 저장, 재시도, 요청 취소, 오류 복구는 호스트가 처리한다.

## 반입과 실행

Node.js 24 이상에서 TypeScript·TSX와 CSS를 번들링하는 웹 호스트를 사용한다. React와 React DOM은 각각 `^19.0.0`이며 호스트가 같은 버전 한 쌍을 제공한다. 다른 Component와 추가 런타임 패키지는 없다. 대화상자는 브라우저의 `HTMLDialogElement.showModal()`을 사용해 배경을 비활성화한다. React Native, Expo, DOM 없는 서버 실행과 네이티브 대화상자가 없는 브라우저는 지원하지 않는다.

다음은 Component 디렉터리에서 시작하는 POSIX 셸 예다. 두 방식은 각각 새 호스트에서 실행한다. 운영 호스트에서는 기존 잠금과 호환되는 React 한 쌍을 사용한다.

```sh
host=$(mktemp -d)
cp examples/basic.tsx "$host/"
echo '{"name":"feedback-host","private":true,"type":"module"}' > "$host/package.json"
```

**기본 소스 복사**는 [src](src) 전체의 상대 경로를 유지한다. 편집기와 번들러 모두 같은 엔트리로 연결한다.

```sh
cp -R src "$host/feedback"
echo '{"compilerOptions":{"paths":{"@shared-components/feedback":["./feedback/index.ts"]}}}' > "$host/tsconfig.json"
```

**npm 패키지**는 위 복사 단계 대신 아래 절차를 따른다. [배포 이력](RELEASES.md)의 기준 커밋과 체크섬을 확인한다. 패키지 파일 목록은 README, package.json과 전체 src다. TSX와 CSS가 node_modules 안에 있어도 변환하도록 호스트를 구성한다.

```sh
npm pack --dry-run --json --offline --ignore-scripts
npm pack --ignore-scripts --pack-destination "$host"
tar -tzf "$host/shared-components-feedback-0.2.0.tgz"
sha256sum "$host/shared-components-feedback-0.2.0.tgz"
echo '{}' > "$host/tsconfig.json"
```

**공통 실행**은 [실행 예제](examples/basic.tsx)를 별도 호스트에서 빌드한다. 아래 버전은 검증한 조합이다.

```sh
(
  set -e
  cd "$host"
  npm install --ignore-scripts --save-exact react@19.3.1 react-dom@19.3.1
  npm install --ignore-scripts -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2
  if test -f shared-components-feedback-0.2.0.tgz; then
    npm install --ignore-scripts --strict-peer-deps ./shared-components-feedback-0.2.0.tgz
  fi
  npm ci --ignore-scripts --strict-peer-deps
  npm ls react react-dom --all
  echo 'import {verify} from "./basic"; verify().then(() => document.title = "Passed")' > main.ts
  echo '{"extends":"./tsconfig.json","compilerOptions":{"jsx":"react-jsx","module":"ESNext","moduleResolution":"bundler","target":"ES2022","strict":true,"noUncheckedSideEffectImports":true,"noEmit":true}}' > check.json
  ./node_modules/.bin/tsc -p check.json
  ./node_modules/.bin/esbuild main.ts --bundle --jsx=automatic --outdir=dist
  echo '<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="main.css"><div id="root"></div><script src="main.js"></script></html>' > dist/index.html
)
```

브라우저에서 `$host/dist/index.html`을 열면 지연된 알림 제거와 새 알림 발행이 엇갈릴 때의 포커스 이동, 재시도, 모달 닫기와 확인, 알림 닫기를 검증하고 페이지 제목이 `Passed`가 된다. ‘다시 불러오기’를 누르면 대기 건수가 증가한다. ‘요청 취소’를 누르고 Tab과 Enter로 확인하면 대기 문구가 사라지고 닫을 수 있는 알림이 보인다.

‘맞춤 배치’를 선택하면 알림은 처리 결과와 닫기 버튼 아래에 메시지를 표시한다. ‘자세히 보기’의 닫기 버튼은 제목 옆으로 이동하고 ‘요청 취소’의 두 버튼은 세로로 배치된다. 선택을 해제하면 기존 배치로 돌아간다.

## 공개 계약

[공개 이름과 타입](component.yaml)은 [엔트리](src/index.ts)에서 가져온다. 각 컴포넌트에는 같은 이름 뒤에 `Props`를 붙인 타입이 있다. 타입은 `import type`으로 가져온다.

```tsx
import { ToastProvider, useToast, type ToastOptions } from "@shared-components/feedback";

function NoticeButton() {
  const { push } = useToast();
  const notice: ToastOptions = { message: "저장했습니다", tone: "success" };
  return <button type="button" onClick={() => push(notice)}>저장 결과 보기</button>;
}

export function App() {
  return <ToastProvider><NoticeButton /></ToastProvider>;
}
```

| 이름 | 입력과 동작 |
| --- | --- |
| ToastProvider | children 아래에서 발행한 알림을 순서대로 함께 표시한다. dismissLabel 기본값은 ‘알림 닫기’이며 메시지를 이어 버튼 이름으로 쓴다. 목록은 polite 라이브 영역이다. |
| useToast | 가장 가까운 Provider의 push를 반환한다. Provider 밖에서는 Error가 발생한다. push는 이벤트나 효과에서 호출하며 반환된 함수를 여러 번 호출해도 해당 알림만 제거한다. |
| ToastOptions | message는 공백 외 문자가 있는 문자열이어야 한다. 위반 시 TypeError다. durationMs는 기본 5000, 0은 자동 종료 없음, 허용 범위는 0~2147483647 정수다. 위반 시 RangeError다. |
| Tone, Alert | tone은 info(기본), success, warning, error다. Alert는 children을 표시하며 error일 때 alert, 그 외에는 status다. 색 외에도 메시지에 의미를 담는다. |
| Modal | open 동안 title로 이름을 지정하고 children을 표시한다. 닫기 버튼(closeLabel 기본 ‘닫기’)과 Escape가 onClose를 호출한다. |
| ConfirmDialog | title과 설명용 children을 받는다. 취소 버튼(cancelLabel 기본 ‘취소’)과 Escape는 onCancel을, 확인 버튼(confirmLabel 기본 ‘확인’)은 onConfirm을 호출한다. |
| Loading | label 기본값 ‘불러오는 중’을 status로 표시한다. 장식용 회전 표시는 동작 줄이기 설정을 따른다. |
| EmptyState | title을 status로 안내하고 action 슬롯에 선택적으로 호스트의 버튼이나 링크를 표시한다. |

알림별 타이머는 표시 후 독립적으로 시작한다. 닫기 버튼에 포커스가 있으면 멈추고 벗어나면 전체 시간으로 다시 시작한다. 직접 닫거나 Provider가 사라지면 타이머를 정리한다.

포커스된 알림을 닫기 버튼이나 반환된 종료 함수로 제거하면 같은 위치의 다음 알림으로 이동한다. 맨 끝이면 이전 알림으로, 목록이 비면 진입 직전의 요소가 여전히 연결되고 포커스 가능할 때 그 요소로 돌아간다. React 전환으로 제거가 지연되면 실제로 사라지는 시점에 포커스를 확인한다. 그 사이 호스트가 다른 곳으로 옮긴 포커스는 유지한다.

수량 제한이나 영속 저장은 없다. 호스트가 발행 빈도를 조정하고 중요한 알림은 별도로 보존한다. 모달이 열린 동안 배경의 알림은 비활성 상태이므로 필요한 안내는 모달 안에 둔다.

두 대화상자는 호스트가 open을 제어한다. 콜백에서 false로 바꾸면 닫히고 내용이 언마운트된다. 콜백의 예외와 비동기 작업은 호스트가 처리한다. 바깥 클릭은 닫기 동작이 아니다. 브라우저가 첫 포커스 대상을 정하므로 확인 설명에는 조작 요소를 넣지 않아야 취소에 먼저 진입한다. Tab과 Shift+Tab은 양 끝에서 순환한다. href와 명시적인 tabIndex가 모두 없는 a 요소는 건너뛴다. 닫을 때 기존 포커스가 여전히 연결되고 포커스 가능하면 복귀한다. 호출 요소가 제거됐다면 호스트가 대상을 정한다.

한 번에 하나의 대화상자를 사용한다. 일반 DOM 순서의 버튼, 링크, 텍스트 입력을 기준으로 하며 양수 tabIndex, Shadow DOM, iframe, 복합 포커스 위젯과 중첩 모달은 지원 범위 밖이다. dialog.close() 직접 호출과 method="dialog" 폼은 호스트의 open 상태와 어긋날 수 있어 사용하지 않는다. 제목과 버튼에는 의미 있는 문구를 지정한다. 문자열은 React 텍스트로 처리한다. children과 action의 JSX, 링크와 콜백은 신뢰할 수 있는 호스트가 제공하고 비밀이나 민감한 값을 넣지 않는다.

### 내부 배치 바꾸기

문구와 색만 바꿀 때는 위 입력과 아래 CSS 변수를 사용한다. [실행 예제](examples/basic.tsx)의 세 렌더러는 각각 선택 사항이다. 생략하면 기본 UI를 표시한다. 지정하면 호스트가 반환한 `ReactNode`를 해당 알림이나 대화상자 안에 표시한다. 렌더 중 호출하므로 부수 효과 없이 작성한다.

| 입력 | 렌더러가 받는 값 | 배치 예 |
| --- | --- | --- |
| `ToastProvider.renderToast` | 각 알림의 `message` 문자열, 기본값이 적용된 `tone`, `dismissButton` | 강조 종류에 맞춘 안내와 버튼을 윗줄에, 메시지를 아랫줄에 둔다. |
| `Modal.renderContent` | `title`, `body`, `closeButton` | 제목과 닫기 버튼을 헤더에 넣고 그 아래에 본문을 둔다. |
| `ConfirmDialog.renderContent` | `title`, `body`, `cancelButton`, `confirmButton` | 설명 아래에 취소와 확인을 차례로 쌓는다. |

```tsx
<ConfirmDialog open={open} title="요청을 취소할까요?" onCancel={close} onConfirm={cancelRequest}
  renderContent={({ title, body, cancelButton, confirmButton }) => (
    <div style={{ display: "grid", gap: 12 }}>
      {title}{body}{cancelButton}{confirmButton}
    </div>
  )}>
  대기 중인 요청을 모두 지웁니다.
</ConfirmDialog>
```

- **컴포넌트**는 알림 목록의 라이브 영역, 타이머, 닫기와 포커스 이동을 관리한다. 포커스된 닫기 버튼이 배치 변경으로 교체되면 같은 알림에 포커스를 복구하고 타이머를 계속 멈춘다. 이때 검색창이나 모달 등 다른 요소가 포커스를 받으면 그 위치를 유지하고 자동 종료 시간을 처음부터 다시 센다. 대화상자의 제목과 본문은 각각 `title` 문자열과 `children`을 담은 React 요소다. 컴포넌트는 제목을 이름으로, 확인 대화상자의 본문을 설명으로 연결하고 버튼 이름·동작, Tab 순환, Escape와 복귀를 관리한다.
- **호스트**는 전달받은 React 요소를 각각 한 번씩 같은 영역 안에 그대로 표시한다. 숨기거나 복제하거나 이벤트·ref를 덮어쓰지 않는다. 알림의 `message`는 텍스트로 한 번 표시하고 추가 조작 요소나 라이브 영역을 넣지 않는다. 여러 Provider를 함께 쓰면 `className`으로 목록 위치가 겹치지 않게 한다.
- 읽기와 Tab 순서, 추가 콘텐츠의 의미와 이름, 대비와 포커스 표시, 좁은 폭에서의 줄바꿈을 확인한다. 확인 대화상자는 취소를 첫 조작 요소로 둔다. 대화상자가 열린 동안 포커스된 요소의 부모 구조와 키를 유지하고 호스트가 컨트롤을 제거하면 다음 포커스도 정한다. 잘못된 배치나 누락을 컴포넌트가 검사하거나 대신 보완하지 않는다.

## 스타일과 운영

모든 컴포넌트와 개별 알림은 className을 받는다. Provider의 클래스는 알림 목록에 적용한다. [지역 CSS](src/feedback.css)의 변수를 호스트의 상위 요소나 전달한 클래스에서 재정의한다. 자식 트리 전체의 테마는 호스트가 감싼 요소에 둔다.

```css
.my-feedback {
  --sc-feedback-radius: 6px;
  --sc-feedback-surface: #172033;
  --sc-feedback-text: #f8fafc;
  --sc-feedback-accent: #b9dcff;
  --sc-feedback-on-accent: #132238;
}
```

내부 클래스와 DOM 순서는 공개 계약에 포함하지 않는다. 다음 변수는 지정하지 않았을 때 표시된 기본값을 사용한다.

| 변수 | 기본값 | 적용 대상 |
| --- | --- | --- |
| `--sc-feedback-text` / `--sc-feedback-surface` | `#192634` / `#fff` | 알림·Alert·대화상자·빈 상태의 글자와 배경 |
| `--sc-feedback-border` / `--sc-feedback-radius` | `#cbd5e1` / `.75rem` | 같은 영역의 테두리와 모서리. 모서리는 제공 버튼에도 적용 |
| `--sc-feedback-info` / `--sc-feedback-success` | `#1d59a7` / `#087656` | 알림·Alert의 정보·성공 강조선 |
| `--sc-feedback-warning` / `--sc-feedback-error` | `#a35c00` / `#bf243b` | 알림·Alert의 경고·오류 강조선 |
| `--sc-feedback-accent` / `--sc-feedback-on-accent` | `#184fa3` / `white` | 확인 버튼 배경과 글자. 강조색은 제공 버튼의 포커스 테두리에도 적용 |
| `--sc-feedback-layer` | `1000` | 고정 알림 목록의 z-index |
| `--sc-feedback-backdrop` | `#0f172a80` | 대화상자 배경막 |

호스트 이미지 빌드 단계에서 잠금 설치와 번들링을 마치고 정적 HTML·JS·CSS만 배포한다. 빌드 도구는 대상 OS·CPU에 맞게 설치한다. 런타임에 별도 시스템 라이브러리, 드라이버, 서비스, 환경변수, 볼륨이나 쓰기 권한이 필요 없다. non-root 정적 서버에 결과물 읽기 권한만 부여한다. 상태는 브라우저 메모리에만 있고 새로고침하면 사라진다.

## 검증과 업데이트

저장소 루트에서 [검증 환경](../../../docs/development/VALIDATION.md#react-web-규약)을 준비하고 다음을 실행한다. [테스트](tests)는 Vitest와 Testing Library로 알림 수명, 실패, 안전한 문자열 처리, 키보드 동작과 상태 안내를 검증한다. jsdom에서는 네이티브 열기·닫기를 대체한다. 두 반입 경로의 실제 동작은 격리한 Chrome에서 검사한다.

```sh
python scripts/validate_registry.py --component feedback
python scripts/verify_components.py --component feedback
python scripts/verify_portability.py --component feedback
```

[CSS 타입 회귀 시험](tests/host-css.ts)은 위 두 방식에서 각각 실행한다. 전역 CSS 선언이 없는 새 호스트를 사용한다. [파일별 선언](src/feedback.css.d.ts)은 feedback.css에만 적용되므로 존재하지 않는 호스트 CSS는 여전히 타입 오류가 된다. 오류가 가려지면 사용하지 않은 `@ts-expect-error` 때문에 시험이 실패한다.

```sh
cp tests/host-css.ts "$host/"
(
  cd "$host" || exit 1
  echo '{"extends":"./check.json","compilerOptions":{"noUncheckedSideEffectImports":true},"include":["host-css.ts"]}' > host-css.json
  ./node_modules/.bin/tsc -p host-css.json
)
```

추가로 위에서 만든 호스트에서 [브라우저 시험](tests/browser.mjs)을 실행한다. Component 디렉터리에서 시작하고 CHROMIUM_PATH는 설치한 Chrome이나 Chromium 실행 파일로 지정한다. 1280px와 320px에서 기본·맞춤 배치 각각의 실제 키 입력, 동적 컨트롤, 포커스 순환과 복귀, 접근성 트리, 동시 알림, 테마와 동작 줄이기를 검증한다. 화면 낭독기의 실제 음성 출력은 시험하지 않았다.

```sh
cp tests/browser.mjs "$host/"
(cd "$host" && npm install --ignore-scripts -D --save-exact playwright-core@1.66.0)
CHROMIUM_PATH=$(command -v google-chrome) node "$host/browser.mjs" "file://$host/dist/index.html"
```

[버전별 기록과 복원 절차](RELEASES.md)에 따라 호스트 잠금과 번들 설정, 원본 해시 및 로컬 변경을 보관하고 업데이트 전에 두 버전의 공개 계약을 대조한다.
