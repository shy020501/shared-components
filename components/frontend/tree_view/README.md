# Tree View 0.2.0

`tree_view`는 호스트가 가진 계층 데이터를 표시한다. 트리의 모양이 달라도 ID와 자식, 이름을 꺼내는 함수만 바꿔서 같은 검색·선택·키보드 탐색을 쓸 수 있다.

## 기본 사용

```tsx
import { useState } from "react";
import { TreeView } from "@shared-components/tree-view";

type Folder = { path: string; name: string; folders?: Folder[] };

export function Browse({ folders }: { folders: readonly Folder[] }) {
  const [open, expand] = useState<string[]>([]);
  const [selected, select] = useState<string[]>([]);
  return <TreeView label="폴더" nodes={folders} getId={f => f.path}
    getLabel={f => f.name} getChildren={f => f.folders ?? []}
    expanded={open} selected={selected}
    onExpandedChange={expand} onSelectionChange={select} />;
}
```

처음에는 최상위 폴더만 보인다. 기본 설정에서 삼각형을 누르면 자식이 펼쳐지고 이름을 누르면 해당 폴더만 선택된다. [파일 탐색기](examples/basic.tsx)의 `verify()`는 빈 `#root`에 화면을 그린 뒤 문서를 펼치고 업무를 선택한다. 결과는 `docs/work`다.

폴더 이름이나 행의 빈 공간을 클릭해도 열고 닫으려면 위 예제의 `<TreeView>`에 `expandOnClick`을 추가한다. 폴더를 열고 닫아도 선택한 파일은 유지된다. 폴더 자체를 선택하려면 Enter 또는 Space를 누른다.

## 설치

Node.js 24 이상, npm 11, ES2022, 브라우저 DOM, 자동 JSX 변환과 CSS를 처리하는 번들러가 필요하다. 호스트는 React와 React DOM 각각 `^19.0.0`의 같은 버전 한 쌍을 제공한다. 별도 런타임 의존성과 다른 Shared Component 의존성은 없다. React Native와 서버 전용 실행은 지원하지 않는다.

아래 명령은 원본의 `components/frontend/tree_view`에서 시작하는 POSIX 셸 예시다. `HOST`는 새 소비자 디렉터리다. 기존 프로젝트에는 선택한 방식의 설정을 합친다. 패키지에는 README, package.json과 src만 들어 있다. 나머지 링크는 원본 저장소의 같은 버전 디렉터리를 기준으로 한다.

```sh
HOST=$(mktemp -d)
(
  cd "$HOST" || exit 1
  echo '{"name":"tree-host","private":true,"type":"module"}' > package.json
  npm install --ignore-scripts --strict-peer-deps --save-exact react@19.3.1 react-dom@19.3.1
)
```

**기본 방식인 소스 복사**에서는 CSS와 선언 파일을 포함해 [src](src/) 전체를 복사한다. 번들러와 TypeScript가 같은 진입점을 보도록 설정한다. 출처와 버전, 원본 Git tree ID와 수정 패치를 보관한다.

```sh
cp -R src "$HOST/tree"
echo '{"compilerOptions":{"paths":{"@shared-components/tree-view":["./tree/index.ts"]}}}' > "$HOST/tsconfig.json"
```

**npm 패키지**를 택하면 소스 복사 단계를 생략한다. 번들러가 패키지 내부의 TSX와 CSS도 처리해야 한다. 파일 목록과 [배포 이력](RELEASES.md)의 SHA-256을 확인하고 설치한다.

```sh
npm pack --dry-run --json --offline --ignore-scripts
npm pack --offline --ignore-scripts --pack-destination "$HOST"
tar -tzf "$HOST"/*.tgz
sha256sum "$HOST"/*.tgz
# 대조 후 설치
(cd "$HOST" && echo '{}' > tsconfig.json && npm install --ignore-scripts --strict-peer-deps ./*.tgz)
```

호스트의 잠금 파일과 설치한 tgz 또는 소스 사본을 보관한다. 빌드에서 생성한 JS와 CSS를 함께 배포한다. 추가 OS·CPU 제약, 관리자 권한, 쓰기 권한, 드라이버, 서비스, 환경변수나 볼륨은 필요 없다.

## 공개 계약

[명세](component.yaml)와 같이 값 `TreeView<T>`와 타입 `TreeViewProps<T>`를 공개한다. 화면에 표시해도 되는 데이터만 넘긴다. 검색이나 비활성 표시는 접근 권한을 검사하지 않는다.

| 입력 | 동작 |
| --- | --- |
| `label`, `nodes` | 트리의 접근 가능한 이름과 루트 배열이다. 빈 배열은 ‘항목이 없습니다.’로 안내한다. |
| `getId`, `getLabel`, `getChildren` | 노드마다 안정적인 고유 문자열, 표시·검색·접근성 이름, 읽기 전용 자식 배열을 반환한다. 잎은 빈 배열이다. 루트와 모든 자식은 원본 순서를 지킨다. ID는 대소문자를 구별하며 이름은 같아도 된다. |
| `expanded`, `onExpandedChange` | 펼친 ID 목록과 다음 전체 목록을 받는 콜백이다. 조상을 접어도 자손의 ID를 지우지 않는다. |
| `selected`, `onSelectionChange`, `multiple` | 기본 단일 선택은 빈 배열이나 한 ID를 받는다. 선택하면 해당 ID 하나를 요청한다. `multiple={true}`는 한 번에 한 ID만 추가하거나 제거한다. 자손으로 전파하지 않는다. |
| `expandOnClick` | 기본값은 `false`다. `true`이면 자식이 있는 행을 클릭할 때 펼침만 전환한다. 잎을 누르거나 검색 중 행을 누르면 기존처럼 선택한다. 삼각형과 키보드 동작은 그대로다. |
| `isDisabled(node)` | 기본은 모두 활성이다. true인 행도 탐색할 수 있으나 선택·펼침 변경을 요청하지 않는다. 호스트가 지정한 기존 상태는 표시하고 자식의 비활성 여부는 개별 판단한다. |
| `query`, `filter(node, query)` | 기본은 빈 문자열로 검색하지 않는다. 길이가 1 이상이면 기본은 양쪽에 `toLowerCase()`를 적용한 이름 부분 검색이다. 공백도 문자다. filter를 주면 원문과 노드로 일치 여부를 정한다. 일치한 노드와 조상만 표시하고 필요한 경로만 임시로 연다. 검색 중에는 펼침 요청이 없고 결과가 없으면 별도 안내한다. |
| `messages` | 선택 문구 객체다. `empty`는 ‘항목이 없습니다.’, `noResults`는 ‘검색 결과가 없습니다.’, `invalid`는 ‘트리 데이터를 확인하세요.’가 기본이다. |

한 조작마다 새 배열을 한 번 전달한다. 토글은 추가 시 끝에 붙이고 제거 시 나머지 순서를 보존한다. **확정은 호스트가 다음 props로 반영할 때** 일어난다. 검색과 교체 자체는 선택·펼침을 변경하지 않는다. 검색 중에도 선택할 수 있다. 검색을 해제하면 현재 외부 값으로 표시한다. 사라진 ID는 화면에서 무시하고 토글 시 보존한다. 목록 정리와 단일 모드로 전환할 때의 선택 축소는 호스트가 한다.

### 상태와 오류

모든 이름과 ID는 공백만 있는 문자열을 허용하지 않는다. `expanded`와 `selected`는 각각 중복 없는 문자열 배열이다. 잘못된 트리 이름, 제어 배열, 선택 개수, 옵션 타입 또는 콜백 구성은 데이터를 읽기 전에 TypeError로 거부한다. 추출기와 필터는 유한한 데이터에서 일관된 결과를 반환하는 순수 함수여야 한다.

닫힌 가지까지 검사한다. 순환, 중복 ID, 잘못된 노드 ID·이름·자식 배열, 빈 칸이 있는 희소 배열, 추출기·필터의 예외나 잘못된 결과는 모든 행을 숨긴다. 원문 없이 오류 문구를 alert로 안내하며 조작을 차단한다. 유효한 데이터로 다시 렌더하면 복구한다. 호스트는 렌더러와 변경 콜백 자체의 예외를 처리한다.

호스트가 문구를 번역할 때는 예를 들어 `messages={{ empty: "No folders", noResults: "No matches" }}`를 전달한다. 생략한 문구는 기본값을 유지한다. 문자열이 아니거나 공백만 있는 값은 TypeError로 거부한다. 트리의 형제인 status 영역은 처음부터 유지한다. 표시할 행이 없으면 검색어 유무에 따라 결과 없음 또는 빈 트리 문구를 갱신한다. 빈 상태와 데이터 오류에서 각각 해당 설명을 트리에 `aria-describedby`로 연결한다.

### 맞춤 표시와 접근성

[카테고리](examples/categories.tsx)는 숫자 키와 별도 관계표를 사용한다. 이름과 번호로 검색하며 다중 선택을 지원한다. messages로 빈 분류와 검색 결과 없음 안내를 바꾼다. `verify()`는 도서와 음악을 눌러 `0, 4`를 남긴다. 예를 들어 기존 props에 아래처럼 행 내용과 스타일을 더한다.

```tsx
import { TreeView, type TreeViewProps } from "@shared-components/tree-view";

export function Catalog(props: TreeViewProps<number>) {
  return <TreeView {...props} multiple className="catalog"
    renderNode={({ node, level, selected }) =>
      <span>{selected ? "✓ " : ""}{props.getLabel(node)} · {level}단계</span>} />;
}
```

`renderNode`는 원본 `node`, 1부터 센 `level`, 화면에 반영된 `expanded`, `selected`, `disabled`를 받아 비대화형 ReactNode를 반환한다. 기본은 이름 문자열이다. 행에 버튼, 링크나 별도 Tab 대상을 넣지 않는다. 호스트는 주입 콘텐츠의 안전성·번역·대비, 표시 이름과 getLabel의 일치, 페이지 이동과 다음 화면의 초점을 책임진다. 기본과 맞춤 모두 트리가 조작 구조를 소유하므로 별도 Headless API는 없다.

[WAI-ARIA 트리 패턴](https://www.w3.org/WAI/ARIA/apg/patterns/treeview/)을 참고해 tree, treeitem과 중첩 group, 이름·레벨·펼침·선택 상태를 제공한다. 트리에 처음 진입할 때까지 데이터나 선택이 바뀌면 표시 순서상 첫 선택 항목을 Tab 대상으로 갱신한다. 보이는 선택이 없으면 첫 행을 쓴다. 진입한 뒤에는 탐색한 위치 한 곳만 Tab 순서에 둔다. 위·아래와 Home·End는 보이는 행 순서로 이동한다. 오른쪽은 펼치거나 첫 자식으로, 왼쪽은 접거나 부모로 이동한다. 검색이나 비활성으로 접을 수 없으면 왼쪽은 부모로 간다. Enter와 Space는 선택한다. 선택 키 반복과 조합 중·수식키 동반 입력은 선택을 요청하지 않는다.

초점 ID가 사라지면 남은 가까운 표시 조상, 첫 표시 노드, 빈 컨테이너 순으로 복귀한다. 이동한 항목은 새 경로를 따른다. 긴 목록에서는 키보드 이동과 복귀 시 초점선이 있는 행을 기준으로 가장 가까운 위치까지 스크롤한다. 같은 행에 초점이 남으면 갱신 전에 보이던 행이 배치 변경으로 가려질 때만 보정한다. 휠로 다른 위치를 읽는 동안 같은 데이터를 다시 렌더해도 스크롤 위치를 유지한다. 트리를 담은 Document 또는 ShadowRoot에서 초점을 확인하고 외부 검색창 등의 초점은 가져오지 않는다. Shadow DOM 호스트는 번들 CSS도 그 루트 안에 넣는다. 트리 자체를 제거할 때 다음 초점은 호스트가 정한다.

`className`은 기본 추가 클래스가 없고 tree 루트에 붙는다. [스타일](src/tree.css)은 해당 트리 범위에 적용한다. 예시 값은 각 변수의 기본값이다. 깊이에 따른 전체 들여쓰기는 폭의 40%까지다.

```css
.catalog {
  --sc-tree-indent: 1.25rem;
  --sc-tree-padding: .375rem;
  --sc-tree-selected: #e0efff;
  --sc-tree-accent: #18549b;
}
```

순서대로 깊이당 들여쓰기, 행 내용 여백, 선택 배경색, 선택선과 키보드 초점 색이다. 길이는 음이 아닌 CSS 길이를 사용한다. [카테고리 스타일](examples/categories.css)은 네 변수와 사용자 콘텐츠의 배치를 함께 바꾼다.

## 운영과 검증

호스트의 React가 렌더링을 맡고 표준 Map과 Set으로 순서·포함 여부를 계산한다. 두 화면에서 같은 표시 경로와 초점 정책을 재사용한다. 별도 탐색 엔진과 전역 스타일·구독은 없다. 검증한 React와 DOM 19.3.1은 MIT 라이선스다. 호스트 배포에 저작권과 라이선스 고지를 보존하고 [보안 공지와 신고 경로](https://github.com/react/react/security)를 확인한다. 검증 버전의 장기 지원을 전제하지 않는다.

렌더마다 전체 노드와 제어 배열을 순회하고 보이는 행을 모두 그린다. 고정 비용 추출기 기준으로 노드와 제어 ID 수에 비례하는 저장 공간에 검색·사용자 렌더 비용이 추가된다. 12,000개 조상 아래의 순환 검출과 별개로 매우 깊은 DOM·대량 표시 성능은 보장하지 않는다. 가상화와 지연 로딩은 제공하지 않는다. 요청 취소·오래된 응답 배제와 캐시를 한 곳에서 관리하도록 호스트가 데이터를 교체한다. 이동과 저장도 호스트가 맡는다. 영속 저장, 통신과 타이머가 없으며 행 제거·언마운트 때 DOM 참조를 해제한다.

저장소의 Linux 검증 환경에서 이 디렉터리 기준으로 실행한다.

```sh
python ../../../scripts/validate_registry.py --component tree_view
python ../../../scripts/verify_components.py --component tree_view
python ../../../scripts/verify_portability.py --component tree_view
```

[이벤트 회귀 시험](tests/tree.test.tsx)과 기본 예제, 두 반입 방식의 strict 타입·번들·격리 브라우저 검사를 포함한다. 별도로 위의 새 호스트를 방식마다 준비해 [실제 조작 시험](tests/browser.mjs)을 실행한다. Chrome 실행 파일은 환경에 맞춰 지정한다.

```sh
cp -R examples "$HOST/"
cp tests/consumer.tsx.fixture "$HOST/consumer.tsx"
cp tests/browser.mjs "$HOST/"
(
  set -e
  cd "$HOST"
  npm install --ignore-scripts --strict-peer-deps -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2 playwright-core@1.66.0
  npm ci --ignore-scripts --strict-peer-deps
  npm ls --all
  echo '{"extends":"./tsconfig.json","compilerOptions":{"jsx":"react-jsx","module":"ESNext","moduleResolution":"Bundler","target":"ES2022","strict":true,"noUncheckedSideEffectImports":true,"noEmit":true,"types":["react","react-dom"]}}' > check.json
  ./node_modules/.bin/tsc -p check.json
  CHROMIUM_PATH="$(command -v google-chrome)" node browser.mjs
)
```

두 예제와 렌더러 교체를 확인하고 320px·1280px에서 각 10개 상태의 표시 순서·접근성 트리의 부모 및 형제 순서·키보드·초점과 포인터 입력을 검사한다. 기본과 맞춤 렌더러로 자식 80개를 표시한 페이지와 높이 200px의 스크롤 영역에서 실제 행 좌표를 검사한다. 휠로 이동한 뒤 호스트 갱신을 세 번 반복하고, 보이는 행의 순서를 뒤집고 복원해 스크롤 위치와 초점 표시를 대조한다. 늦은 데이터 공급, Shadow DOM 안의 초점 복귀, 외부 입력과 상태 영역 유지도 확인한다. 업데이트 전 [명세](component.yaml), [개발 잠금](package-lock.json)과 호스트 잠금을 비교하고 반입·브라우저 시험을 반복한다. 복원 기준은 [배포 이력](RELEASES.md)에 있다.
