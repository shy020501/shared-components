# Search & Selection 0.1.0

팀 이름을 입력하면 일치하는 후보를 보여 준다. ↓와 ↑로 후보를 찾고 Enter로 선택한다. 선택한 팀은 검색 결과가 바뀌어도 태그로 남는다. 태그를 누르면 선택이 해제되고 입력으로 돌아온다.

```tsx
import { useState } from "react";
import { SearchSelection } from "@shared-components/search-selection";

function Pick() {
  const [value, setValue] = useState<string[]>([]);
  return <SearchSelection label="팀" items={["기획", "개발"]} getId={x => x}
    getLabel={x => x} value={value} onChange={setValue} />;
}
```

처음에는 선택이 없다. “개”를 입력하면 “개발”만 남는다. ↓, Enter를 누르면 `value`가 `["개발"]`이 되고 입력은 비워진다. [실행 예제](examples/basic.tsx)는 로컬 단일 선택과 [비동기 확장 예제](examples/extended.tsx) 두 화면을 함께 확인한다.

## 반입

Node.js ≥24, npm 11, React와 React DOM 각각 `^19.0.0` 한 쌍, TSX와 CSS를 처리하는 브라우저 번들러가 필요하다. ESM 진입점은 `src/index.ts`다. TypeScript strict, JSX 자동 변환, Bundler 방식으로 해석하며 패키지 안의 TSX도 변환 대상에 넣는다. 번들러가 생성한 CSS를 페이지에 연결한다.

- **기본 소스 복사** — `src/` 전체를 호스트의 `search_selection/`에 복사한다. 상대 CSS와 선언 파일을 유지한다. 공개 이름을 `tsconfig.json`의 `compilerOptions.paths`에서 `"@shared-components/search-selection": ["./search_selection/index.ts"]`로 매핑하고 번들러에도 같은 경로를 적용한다.
- **패키지** — 이 디렉터리에서 `npm pack --offline --ignore-scripts`로 만들고 호스트에서 `npm install --ignore-scripts --strict-peer-deps ./shared-components-search-selection-0.1.0.tgz`로 설치한다. 별도 경로 매핑은 쓰지 않는다.

호스트가 peer를 제공하고 잠금 파일과 반입 버전을 보관한다. [재현 이력](RELEASES.md)에 소스와 패키지 대조 방법이 있다. React 상태와 표준 DOM·AbortController로 두 화면의 선택 규칙과 요청 수명을 공유한다. 추가 런타임, 라우터, 폼 또는 네트워크 클라이언트는 필요 없다. React와 React DOM의 설치본은 MIT다. 호스트 배포 시 저작권과 라이선스 고지를 보존하고 잠금 갱신마다 보안 공지, 지원 상태와 두 반입을 다시 확인한다. 특정 버전의 장기 지원을 가정하지 않는다.

## 데이터와 검색

[전체 타입과 서명](component.yaml)의 `SearchSelectionConfig<T>`가 컴포넌트와 Hook의 공통 입력이다.

| 입력 | 동작 |
| --- | --- |
| `getId`, `getLabel` | 순수 함수로 항목의 안정적인 고유 문자열 ID와 사용자에게 읽어 줄 이름을 반환한다. 둘 다 공백뿐인 값은 거부한다. ID는 변환 없이 비교한다. 이름과 순서가 같아도 다른 ID는 별개다. |
| `value`, `onChange` | 호스트가 선택한 항목 배열을 보관한다. 조작 시 새 배열을 전달하고 다음 value로 확정한다. 검색 결과의 새 객체로 기존 선택을 덮어쓰지 않는다. 최신 이름 반영도 호스트가 맡는다. |
| `getRemoveLabel(item)` | 선택 사항이다. 제거 버튼의 접근 가능한 이름을 반환한다. 기본값은 “항목명 제거”다. 지정하면 눈에 보이는 태그 문구를 포함하는 비어 있지 않은 이름을 반환한다. |
| `multiple` | 기본 false로 0~1개, 다른 항목을 선택하면 교체한다. true면 끝에 추가하며 제거 시 나머지 순서를 유지한다. 같은 ID 재선택은 통지하지 않는다. |
| `items` 또는 `search` | 정확히 하나만 제공한다. 로컬은 빈 문자열이면 전체, 그 외에는 이름과 검색어를 소문자로 바꾸어 부분 일치시킨다. 비동기는 빈 문자열도 요청하며 응답 순서를 유지한다. |
| `filter(item, query)` | 지정하면 로컬 기본 비교를 대체하거나 비동기 결과를 추가로 거른다. 빈 검색어도 전달한다. ID 유효성은 필터로 숨겨진 후보까지 검사한다. |
| `isDisabled(item)` | 기본 false다. true인 후보는 방향키가 건너뛰고 클릭해도 선택되지 않는다. 이미 선택한 항목은 비활성으로 바뀌어도 태그에서 제거할 수 있다. |

초점, 클릭, 입력 또는 보조키 없는 ↑·↓로 검색 상태를 표시한다. 후보가 있을 때만 목록을 펼친다. Shift·Ctrl·Alt·Meta와 함께 누른 방향키는 브라우저에서 텍스트 편집 등에 사용할 수 있다. 처음에는 활성 후보가 없다. ↓는 처음부터, ↑는 끝에서 시작해 순환한다. 활성 후보가 사라지거나 비활성이 되면 활성 위치를 지운다.

검색 입력에서 Enter를 누르면 검색 안내 상태(`showStatus`)에 따라 동작이 달라진다.

- 안내 중에는 Enter로 상위 폼이 암묵적으로 제출되는 것을 막는다. 활성 후보가 있으면 그 후보만 확정하고 검색어를 비운 뒤 목록과 안내를 닫는다. 활성 후보가 없으면 기존 선택과 검색어를 유지한다. 로딩·빈 결과·오류로 목록이 접혀 있어도 같은 규칙이 적용된다.
- Escape를 누르거나 입력에서 초점이 벗어나면 검색어를 보존하고 목록과 안내를 닫는다. 안내를 닫은 뒤의 Enter와 제출 버튼을 통한 명시적 제출은 호스트 폼이 처리한다.

문자를 조합하는 동안에는 입력기가 Enter를 처리한다. 초안만 표시하고 확정된 문자열부터 검색한다. Tab으로 태그 버튼에 이동해 Space 또는 Enter로 태그를 제거할 수 있다.

### 비동기 다중 선택

```tsx
import { useState } from "react";
import { SearchSelection } from "@shared-components/search-selection";

type Team = { key: string; name: string; archived: boolean };
type Lookup = (query: string, signal: AbortSignal) => Promise<readonly Team[]>;

function Reviewers({ lookup }: { lookup: Lookup }) {
  const [value, setValue] = useState<Team[]>([]);
  return <SearchSelection label="검토 팀" className="reviewers" multiple
    search={lookup} getId={team => team.key} getLabel={team => team.name}
    isDisabled={team => team.archived} value={value} onChange={setValue}
    renderItem={({item, selected}) => <strong>{selected && "✓ "}{item.name}</strong>}
    getRemoveLabel={item => `#${item.name} 제거`}
    renderTag={({item}) => <em>#{item.name}</em>} />;
}
```

마운트 시 빈 질의로 시작한다. `search`는 모듈 함수 또는 `useCallback`으로 참조를 유지하고 검색 기준이 바뀔 때만 교체한다. Hook 호출 때마다 새 함수를 만들면 요청이 반복될 수 있다. 검색어 또는 함수 변경, 로컬 전환, 해제 시 이전 신호를 중단한다. 중단을 무시한 응답과 실패도 버린다. 개발 중 StrictMode가 마운트를 반복할 수 있다. 닫기만 해서는 중단하지 않는다. 빈 검색어로 돌아갈 때도 질의가 바뀌면 새로 요청한다.

- `loading` 동안 이전 후보를 숨긴다. 결과가 있으면 `ready`, 없으면 `empty`다. 실패, 잘못된 결과, 중복·누락 ID, 후보 추출·필터·비활성 판정 실패는 전체 후보를 비우고 `error`로 알린다. 원본 오류를 출력하지 않는다. 선택값은 유지되며 검색어나 데이터 공급자를 바꾸면 다시 검색한다.
- 잘못된 정적 속성, 비어 있는 이름, 중복된 선택 ID는 TypeError, 단일 모드의 복수 선택은 RangeError다. 구성과 제어 값은 요청 전에 검사한다. 호스트가 제공하는 순수 함수와 JSX, 이벤트 처리기의 유효성 및 예외 처리는 호스트 책임이다.
- 별도 캐시나 자동 재시도는 없다. 최신 응답 한 묶음과 현재 후보·선택의 인덱스를 사용한다. 렌더마다 후보 수와 선택 수에 비례해 순회하고 화면 밖 후보도 생성한다. 가상화하지 않는다. 호스트가 응답 크기, 입력 빈도, 동시 요청과 시간 제한을 정한다. 신호를 외부 작업에 전달하고 종료 시 자원을 회수한다. 중단을 무시한 요청은 완료까지 요청별 참조와 외부 자원을 남길 수 있고 이미 처리한 작업은 취소되지 않는다. 권한·제출 데이터는 서버에서 재검증한다.

## 표현과 접근성

`SearchSelectionProps<T>`는 공통 입력 외에 필수 `label`과 선택적인 루트 `className`, `renderItem({item, active, selected, disabled})`, `renderTag({item})`를 받는다. 기본 클래스 지정은 없다. 렌더러는 기본 이름 텍스트 대신 비대화형 ReactNode를 반환한다. 링크나 버튼을 중첩하지 않는다. 컴포넌트가 이름, 선택·비활성 표시, 상태 안내, 줄바꿈, 키보드와 초점을 맡는다. 표시 이름은 getLabel과 같은 의미로 유지한다. 짧은 화면에서 입력이 보이도록 기본 태그 영역은 높이 20dvh, 목록은 16rem과 25dvh 중 작은 값으로 제한한다. 더 긴 내용은 각 영역 안에서 스크롤한다.

루트 클래스에서 아래 CSS 변수를 재정의한다. 외부 화면에 적용되는 전역 규칙은 없다.

| 이름 | 기본값 | 적용 |
| --- | --- | --- |
| `--sc-selection-gap` | `.5rem` | 행 및 태그 간격 |
| `--sc-selection-focus` | `Highlight` | 입력, 제거 버튼, 활성 후보의 외곽선 |
| `--sc-selection-active` | `#e0efff` | 활성 후보 배경 |
| `--sc-selection-ink` | `#102640` | 활성 후보 글자 |

입력 위치나 전체 구조가 달라지면 [Cards 예제](examples/extended.tsx)처럼 `useSearchSelection<T>(config)`의 `SearchSelectionState<T>`를 사용한다. `query`는 확정된 문자열, `status`는 검색 상태, `options`는 후보 배열, `activeId`는 활성 ID 또는 null이다. `showStatus`는 상태 안내를 표시할지 나타낸다. 처음에는 false다. 목록을 숨긴 채 로딩·빈 결과·오류를 알릴 수 있으므로 상태 안내에 입력의 aria-expanded를 사용하지 않는다.

1. 실제 input에 `inputProps`, ul에 `listProps`, 각 li에 `getOptionProps(item)`, 선택 태그의 button에 `getRemoveProps(item)`를 같은 렌더에서 통째로 펼친다. 현재 후보나 선택에 없는 ID를 각각 조회하면 RangeError다.
2. Hook이 입력과 목록 ref, 활성 옵션 연결, 목록 열림과 숨김, 키보드·조합·포인터 처리, 제거 이름과 초점 복귀를 제공한다. ref와 이벤트를 추가하면 합성하고 id, role, aria 속성과 기본 탭 순서를 보존한다. 제거 문구를 바꿀 때는 `getRemoveLabel`을 함께 지정한다. 예제의 “#기획 삭제”는 표시 문구와 접근 가능한 이름이 같다.
3. 호스트가 입력 label과 목록 이름, 읽을 수 있는 상태 안내, 활성·선택·비활성 표현, 초점 윤곽, 좁은 화면과 대체 조작을 관리한다. 주입 문구, 번역, 페이지 이동과 새 화면 초점, 해제한 화면의 호스트 자원도 관리한다. 예제는 태그를 위에 두고 목록 아래에 입력을 둔다.
4. Hook은 먼저 목록 안에서 활성 후보까지 이동한다. 입력이나 후보가 화면 또는 바깥 스크롤 영역에 가려지면 보이는 데 필요한 만큼 스크롤한다. 둘 다 보이면 바깥 위치를 유지하고 한 화면에 담을 수 없으면 입력을 우선한다. 호스트는 ul에 높이 제한과 `overflow: auto`를 지정하고 입력 윤곽에 맞게 `scroll-margin-block`을 둔다. 고정 헤더가 있으면 스크롤 여백과 배치를 조절한다.

## 검증

저장소 루트에서 준비한 검증 도구로 실행한다.

```sh
python scripts/validate_registry.py --component search_selection
python scripts/verify_components.py --component search_selection
python scripts/verify_portability.py --component search_selection
```

추가 [실제 브라우저 비교](tests/browser.mjs)는 두 방식마다 빈 소비자에서 실행한다. 소비자에 위 반입 방식 하나와 `examples/`를 두고 `tsconfig.json`에 strict, noEmit, ES2022, ESNext, Bundler, react-jsx와 해당 방식의 paths를 설정한다. 검증용 React·DOM과 타입은 이 항목 잠금의 버전을 사용한다. 별도 도구 디렉터리에 저장소 루트의 package.json과 package-lock.json을 복사하고 `npm ci --ignore-scripts --strict-peer-deps`를 실행한 뒤 browser.mjs를 그곳에 복사한다. 도구 경로를 TOOLS, 설치한 Chrome 실행 파일을 CHROMIUM_PATH로 지정한다.

```sh
node "$TOOLS/node_modules/typescript/bin/tsc" -p tsconfig.json
CHROMIUM_PATH="$CHROMIUM_PATH" node "$TOOLS/browser.mjs"
```

설치에 필요한 공개 패키지를 미리 준비하고 원본과 외부망을 차단한 환경에서 실행한다. 시험은 127.0.0.1 임의 포트에서만 응답한다. 320px와 1280px에서 기본, 내용 교체, 직접 배치 화면을 비교한다. 320×240에서는 40개 후보의 처음과 끝, 태그 9개의 키보드 접근과 초점 복귀를 확인한다. 페이지 위쪽, 앞에 160px 콘텐츠가 있는 위치, 별도 스크롤 영역에서 입력 윤곽과 활성 후보의 실제 가시 범위를 비교한다. 일반 폼에서 검색 중 기존 선택값이 잘못 제출되지 않는지, 닫은 뒤 Enter와 명시적 버튼 제출은 가능한지도 확인한다. 브라우저로 보낸 터치 이벤트와 조합 이벤트는 실기기·실제 입력기 검증과 구분한다.
