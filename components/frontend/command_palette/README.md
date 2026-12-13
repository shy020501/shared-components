# Command Palette 0.1.0

사용자가 **명령 열기** 버튼이나 Ctrl+K, Meta+K로 목록을 열고 이름 또는 키워드를 검색한다. 첫 실행 가능 항목이 선택된다. ↑·↓로 이동한 뒤 Enter를 누르거나 항목을 클릭하면 호스트가 명령을 실행한다.

```tsx
import { CommandPalette } from "@shared-components/command-palette";

export function PageActions() {
  return <CommandPalette commands={[
    { id: "top", label: "맨 위", keywords: ["시작"], run: () => window.scrollTo(0, 0) },
  ]} />;
}
```

‘시작’을 검색하고 Enter를 누르면 페이지가 맨 위로 이동한다. 성공하면 창이 닫히고 열기 전 요소로 초점이 복귀한다. [명세](component.yaml)와 [기본 실행 예제](examples/basic.tsx)에서 타입과 동작을 확인할 수 있다.

## 반입

Node.js ≥24와 npm 11에서 호스트가 React와 React DOM 각각 `^19.0.0` 한 쌍을 설치한다. TypeScript strict, ESM, react-jsx와 CSS를 처리하는 브라우저 번들러를 사용한다. 모든 방식에서 TSX를 변환하고 번들 CSS를 페이지에 연결한다.

- **소스 복사 (기본)** · `src/` 전체를 호스트의 `src/command_palette/`로 복사한다. CSS와 `palette.css.d.ts`도 포함한다. 호스트의 `src/`에서 `./command_palette/index`로 가져오거나 TypeScript와 번들러 양쪽에서 위 패키지 이름을 해당 파일에 매핑한다.
- **npm 패키지** · 이 디렉터리에서 `npm pack --offline --ignore-scripts`를 실행하고 [배포 이력](RELEASES.md)과 해시를 대조한다. 호스트에 파일을 옮겨 `npm install --ignore-scripts --strict-peer-deps ./shared-components-command-palette-0.1.0.tgz`로 설치한다. 진입점은 `./src/index.ts`다.

DOM, 네이티브 모달 dialog와 :modal 선택자, AbortController가 필요하다. 추가 런타임 의존과 다른 Component 의존은 없다. React 상태와 브라우저 기본 기능으로 모달 범위와 취소를 처리하고, 실행 중복과 오래된 응답 차단을 여러 화면에서 공유한다. 별도 단축키 관리자나 검색 서비스를 설치할 필요가 없다. 호스트가 React와 DOM의 잠금, MIT 라이선스 고지와 보안 업데이트를 관리한다. Node는 빌드 시 사용하며 브라우저에는 정적 번들만 배포한다. 서버, 영속 저장소, 환경변수나 특수 권한이 필요 없다.

## 검색과 표시 바꾸기

```tsx
import { CommandPalette, type CommandPaletteProps } from "@shared-components/command-palette";

const props: CommandPaletteProps = {
  className: "workspace-commands",
  shortcut: { key: "j", alt: true },
  commands: [
    { id: "start", label: "맨 위", group: "이동", run: () => window.scrollTo(0, 0) },
    { id: "end", label: "맨 아래", group: "이동", run: () => window.scrollTo(0, document.body.scrollHeight) },
  ],
  search: (command, query) => command.id.startsWith(query.toLowerCase()),
  renderGroup: ({ group, count }) => <strong>{group} ({count})</strong>,
  renderCommand: ({ command, active, disabled, pending }) => (
    <span style={{ display: "flex", justifyContent: "space-between" }}>
      <strong>{command.label}</strong>
      <small>{pending ? "실행 중" : disabled ? "잠김" : active ? "↵" : command.id}</small>
    </span>
  ),
};
export const Actions = () => <CommandPalette {...props} />;
```

```css
.workspace-commands {
  --sc-command-accent: #673487;
  --sc-command-radius: 1rem;
}
```

[맞춤 예제](examples/extended.tsx)에서는 Alt+J로 열고 `en`을 입력하면 ‘이동 (1)’ 아래 ‘맨 아래’만 남는다.

| 입력 | 동작과 기본값 |
| --- | --- |
| `commands` | 필수 배열이다. 빈 배열도 허용한다. 각 `Command`는 고유하고 안정적인 문자열 `id`, 표시 이름 `label`, 실행 함수 `run`을 가진다. 선택 값은 문자열 배열 `keywords`, 문자열 `group`, `disabled`(기본 false), `revision`(기본 숫자 0)이다. 값과 목록을 바꿀 때 새 객체와 배열을 전달한다. |
| `search(command, query)` | 빈 검색어는 필터를 호출하지 않고 원래 순서 그대로 표시한다. 기본은 label 또는 개별 keyword에 대한 대소문자 무시 부분 일치다. 교체 시 원문 질의를 받아 포함 여부를 동기적으로 boolean으로 반환한다. 예외가 발생하거나 반환 타입이 다르면 해당 질의의 부분 결과도 모두 지우고 오류 원문 없이 검색어 변경을 안내한다. 검색창에서 질의를 수정하면 다시 검색한다. |
| `renderGroup` | 검색 후 같은 group이 연속하는 구간마다 제목을 그린다. group이 없으면 제목도 없다. 기본은 그룹명이며 count는 비활성 항목을 포함한 구간의 항목 수다. |
| `renderCommand` | 기본은 label이다. active는 현재 선택, disabled는 명령 자체의 비활성 여부, pending은 해당 명령이 실행 중임을 나타낸다. 실행 중에는 다른 항목도 확정할 수 없다. |
| `className` | 기본은 미지정이다. 루트에서 상속되는 `--sc-command-accent`(기본 `#1557a1`)는 초점 윤곽과 선택 표시, `--sc-command-radius`(기본 `0.625rem`)는 버튼·창·입력·항목의 모서리에 적용한다. |

검색 함수는 동기 필터다. 잘못 반환한 Promise의 결과를 검색에 사용하지 않는다. 표준 생성 동작을 따르는 네이티브 Promise라면 다른 창이나 iframe에서 생성한 경우에도 거부를 처리한다. `constructor` 또는 `Symbol.species`를 읽거나 후속 Promise를 만들 때 예외가 발생하면 화면과 검색 오류 안내는 유지하지만 거부 처리기를 연결하지 못할 수 있다. 이런 값과 호스트가 시작한 별도 비동기 작업의 거부 처리는 호스트가 맡는다.

빈 문자열과 공백뿐인 이름·ID·그룹·키워드, 중복 ID, 잘못된 타입은 초기화 전에 TypeError로 거부한다. search와 렌더러는 반복 호출 가능한 순수 함수다. 렌더러는 비대화형 ReactNode만 반환하고 접근 가능한 이름과 일치하는 텍스트를 유지한다. HTML 삽입, 링크, 버튼, 초점 대상 추가를 피한다. 호스트가 제공하는 문구와 스타일의 번역·대비·줄바꿈은 호스트가 확인한다. 기본과 맞춤 모두 컴포넌트가 dialog·combobox·listbox·option 구조, 이름, 상태, 오류 안내, 키보드와 초점을 소유한다. 마크업 전체를 맡기는 Hook은 제공하지 않는다.

## 단축키와 수명

- 기본값은 Ctrl 또는 Meta 하나와 K다. `shortcut={false}`는 문서 키 구독을 해제하고 버튼은 유지한다. 객체를 주면 KeyboardEvent.key(문자 대소문자 무시, 공백 키는 " ")와 ctrl·meta·alt·shift가 정확히 일치해야 한다. 생략한 보조 키는 false다. 운영체제나 브라우저가 가로채는 조합, 다른 위젯의 조작과 겹치는 조합은 피한다.
- 이미 처리된 키, 자동 반복, IME 조합, input·textarea·select·편집 영역에서는 열지 않는다. 중복 바인딩은 먼저 처리한 쪽이 기본 동작을 취소한다. 닫힌 동안만 인스턴스당 문서 keydown 리스너가 최대 하나다. 설정 교체, 열기와 해제 때 회수한다. 중첩 모달은 지원하지 않는다.
- 열린 Shadow DOM의 편집 여부는 이벤트 경로에서 확인하고, 열기 직전 내부에 초점을 둔 버튼이 있으면 그 버튼으로 돌아간다. 닫힌 Shadow DOM은 내부 편집기가 문서에 노출되지 않는다. 이때 호스트는 편집기에서 `keydown`의 `event.stopPropagation()`을 호출하거나 외부에 실제 편집 역할(예를 들어 `role="textbox"`)을 노출해야 한다. 편집기가 이미 `preventDefault()`로 처리한 키도 무시한다.
- 열 때 검색창에 초점을 두고 질의를 초기화한다. 질의 변경 시 첫 실행 가능 항목을 선택한다. 순서가 바뀌면 활성 ID를 유지하고 사라지거나 비활성이 되면 첫 실행 가능 항목으로 이동한다. 방향키는 비활성 항목을 건너뛰며 순환한다. Tab과 Shift+Tab은 검색창과 닫기 사이를 순환한다. Escape와 닫기 버튼은 실행 중에도 창을 닫는다. SVG 링크에서도 성공하거나 Escape로 닫으면 열기 전 링크로 돌아간다. 원래 초점 대상이 없는 경우 열기 버튼을 사용한다. 호스트가 대상을 제거하거나 페이지를 바꾸면 새 화면의 초점은 호스트가 맡는다.
- 포인터로 항목을 선택할 때 초점 이동으로 목록이 바뀌면 실행 직전에 다시 확인한다. 사라지거나 비활성화된 항목, 현재 검색 결과에서 제외되거나 revision이 바뀐 항목은 실행하지 않는다. 같은 ID·revision에서 함수만 바뀌면 최신 함수를 호출한다. 호스트가 `run(signal)`에서 권한과 최신 데이터를 다시 검사하고 실행한다. 성공은 void 반환 또는 Promise 이행이다. 예외와 거부는 원문을 표시하거나 기록하지 않고 창을 유지하며 고정 오류를 알린다. 재시도 안내는 실패한 ID와 revision이 유효하고 해당 명령이 선택되어 있을 때만 표시한다. 다른 항목으로 이동하면 안내를 지운다. 다시 실행하려면 직접 확정한다. 자동 재시도나 시간 제한은 없다. 표시할 데이터와 ID에 비밀을 담지 않는다.
- 같은 ID의 실행 의미가 바뀌면 `revision`을 바꾼다(유한수 또는 공백뿐이지 않은 문자열). 함수 참조만 바뀌면 기존 실행 잠금이 유지된다. 삭제·비활성화·revision 변경·닫기·언마운트 시 진행 요청을 무효화하고 signal을 중단한다. 이후 도착한 성공과 실패는 새 화면이나 초점을 바꾸지 않는다. React가 상태를 보존하면서 화면의 효과를 정리하면 진행 요청을 중단한다. 화면을 다시 표시해도 중단한 요청을 재개하지 않으며 직접 다시 실행할 수 있다.
- 검색과 렌더 비용은 목록과 문자열 길이에 비례한다. 전체 결과를 렌더하며 가상화하지 않는다. 인스턴스마다 현재 요청 한 건을 추적한다. 신호를 무시하는 미완료 Promise는 호출마다 콜백과 관련 참조를 유지할 수 있어 취소와 재실행을 반복하면 누적될 수 있다. 호스트가 중단·시간 제한·정리·이미 수행된 작업의 보상과 서버 중복 방지를 담당한다.

## 검증

이 디렉터리에서 Linux, bubblewrap, Python 검증 도구, Node 24, npm 11과 Chrome으로 실행한다.

```sh
python ../../../scripts/validate_registry.py --component command_palette
python ../../../scripts/verify_components.py --component command_palette
python ../../../scripts/verify_portability.py --component command_palette
```

첫 명령은 등록 후보 행을 출력한다. 두 번째는 [Vitest](tests/palette.test.tsx)와 기본·확장 사용을 묶은 `verify()`를 검사한다. 세 번째는 npm 패키지와 소스 복사마다 공개 이름, strict 타입 검사, esbuild와 Chrome에서 예제를 확인한다.

[브라우저 상호작용 시험](tests/browser.mjs)은 별도로 아래와 같이 준비한다. POSIX 셸에서 이 디렉터리를 기준으로 시작한다. `tools`는 저장소 루트의 package.json과 package-lock.json으로 `npm ci --ignore-scripts --strict-peer-deps`를 마친 별도 검증 도구 경로다. 각 방식마다 새 `host`에 React와 DOM 19.3.1 및 타입 19.3.3과 19.3.0을 설치한다. npm 방식은 위 tarball을 설치하고 소스 방식은 `src`를 `host/copy`에 복사한다.

```sh
cp -R examples "$host/"
cp tests/browser.mjs "$tools/"
(
  cd "$host"
  paths='{}'
  if test -d copy; then paths='{"@shared-components/command-palette":["./copy/index.ts"]}'; fi
  cat > tsconfig.json <<JSON
{"compilerOptions":{"strict":true,"noEmit":true,"module":"ESNext","moduleResolution":"Bundler","jsx":"react-jsx","target":"ES2022","paths":$paths,"types":["react","react-dom"]},"include":["examples"]}
JSON
)
```

다음은 원본과 외부 네트워크를 차단하고 도구, 호스트와 전용 npm 캐시를 제공한 환경에서 실행한다. `CHROMIUM_PATH`는 설치한 브라우저 경로다.

```sh
cd "$host"
npm ci --ignore-scripts --offline --strict-peer-deps
npm ls --offline --all
node "$tools/node_modules/typescript/bin/tsc"
CHROMIUM_PATH="$CHROMIUM_PATH" node "$tools/browser.mjs"
```

[시험 호스트](examples/interaction.tsx)를 임시 로컬 포트에서 열어 두 배치와 320px·1280px 뷰포트 각각의 초점, 키보드, 포인터, 테마, 접근성 트리, 호출 수와 구독 회수를 확인한다. 검증 호스트는 고정한 React 19.3.1의 Activity로 화면 숨김과 복귀도 확인한다. 배포 소스에서는 Activity를 사용하지 않는다. Meta와 조합 입력은 합성 이벤트다. 실제 OS 단축키, 물리 키보드·모바일 기기, 화면 낭독기 음성, 다른 브라우저와 모든 허용 버전은 검증하지 않았다.
