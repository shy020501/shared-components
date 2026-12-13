# Data Table

`data_table`은 브라우저에 이미 있는 읽기 전용 행을 검색하고 열별로 좁혀 보는 React Web 표다. 열마다 원본 데이터에서 값을 꺼내는 방법과 화면에 그리는 방법을 따로 정한다. 예를 들어 재고는 숫자로 정렬하면서 셀에는 단위를 붙일 수 있다.

렌더할 때 전체 행과 열을 순회한다. 서버 페이지 처리, 가상 스크롤, 다중 열 정렬과 상태 저장은 지원하지 않는다. 서버에서 일부 페이지만 받거나 접근 권한을 적용해야 하면 호스트에서 먼저 처리한다. TanStack Table도 검토했으며 단일 열 정렬과 로컬 배열 처리만 필요해 표준 배열 연산과 React 상태를 사용했다.

## 환경과 설치

Node.js 24 이상, ES2022, 웹 DOM과 CSS, 자동 JSX 변환과 TypeScript 소스를 지원하는 번들러가 필요하다. React와 React DOM은 각각 `^19.0.0`인 같은 버전 한 쌍을 호스트가 제공한다. 추가 런타임 패키지와 다른 Shared Component 의존성은 없다. React Native와 Expo는 지원하지 않는다.

두 방식 중 하나만 선택한다. 아래 명령은 저장소의 `components/frontend/data_table`에서 시작하는 POSIX 셸 예시다. npm 설치본에는 README, package.json과 src가 들어 있다. 패키지에 없는 명세, 이력, 예제와 검증 파일 링크는 원본 저장소의 같은 버전 디렉터리 기준이다. `HOST`는 호스트 프로젝트 루트의 절대 경로로 설정한다. React가 없는 새 호스트에서는 먼저 `(cd "$HOST" && npm install --save-exact react@19.3.1 react-dom@19.3.1)`을 실행한다. 빌드용 타입은 React 19에 맞춘다.

**소스 복사 기본 방식**은 [src](src/)의 선언 파일과 CSS를 포함한다. 기존 사본을 덮어쓰지 않고 새 경로로 복사한다.

```sh
mkdir -p "$HOST/src"
mkdir "$HOST/src/data_table" && cp -R src/. "$HOST/src/data_table/"
```

호스트의 tsconfig.json에서 `compilerOptions.paths`에 `"@shared-components/data-table": ["./src/data_table/index.ts"]`를 추가한다. 번들러도 같은 별칭을 해석하게 설정한다. 소스 커밋, tree ID와 로컬 패치를 보관한다.

**npm 패키지**에는 동일한 TSX 소스가 들어 있다. 호스트 번들러에서 이 패키지의 TSX와 CSS 처리를 허용한다. [배포 이력](RELEASES.md)의 기준 커밋과 체크섬을 대조한 뒤 설치한다.

```sh
out="$HOST/vendor/data-table-0.2.0"
mkdir -p "$HOST/vendor"
mkdir "$out" || exit 1
npm pack --offline --ignore-scripts --pack-destination "$out"
tar -tzf "$out"/*.tgz
sha256sum "$out"/*.tgz
# 대조가 끝나면 실행한다.
(cd "$HOST" && npm install --ignore-scripts --strict-peer-deps "$out"/*.tgz && npm ls react react-dom --all)
```

잠금 파일로 재설치할 때도 tarball이 필요하므로 위 경로에 보관한다. 두 방식 모두 호스트의 의존성 잠금을 보존한다.

## 최소 사용법

```tsx
import { DataTable, type DataTableColumn } from "@shared-components/data-table";

type Book = { id: number; title: string; stock: number };
const columns: readonly DataTableColumn<Book>[] = [
  { id: "title", title: "도서명", accessor: row => row.title, filter: true },
  { id: "stock", title: "재고", accessor: row => row.stock, sortable: true,
    cell: row => <strong>{row.stock}권</strong> },
];

export function Inventory({ books }: { books: readonly Book[] }) {
  return <DataTable rows={books} columns={columns} getRowId={row => row.id}
    caption="도서 재고" pageSize={2} className="inventory" />;
}
```

[실행 예제](examples/basic.tsx)의 `verify()`는 빈 `#root`에 카드 목록과 기본 표를 차례로 마운트하고 로딩, 오류, 빈 결과, 정렬과 페이지 이동을 확인한다. 성공하면 재고 오름차순으로 ‘산’과 ‘강’이 보이고 다음 페이지에는 ‘바다’만 있다. 실패하면 예외를 던진다.

## 공개 계약

[공개 진입점](src/index.ts)에서 `DataTable<T>(props: DataTableProps<T>)`와 `useDataTable<T>`, 네 타입을 가져온다. [명세](component.yaml)에 전체 서명이 있다.

| DataTableProps&lt;T&gt; | 계약과 기본값 |
| --- | --- |
| `rows`, `columns` | 필수 읽기 전용 배열. 빈 행 목록은 허용한다. 열은 한 개 이상 필요하다. |
| `getRowId(row)` | 필수. 행마다 안정적인 문자열 또는 유한한 숫자를 반환한다. 문자열 변환 후 고유해야 하며 공백뿐인 ID는 거부한다. |
| `pageSize` | 기본 10. 양의 안전 정수만 허용한다. |
| `caption`, `className` | 각각 ‘데이터 표’와 추가 클래스 없음. 여러 표에는 구별되는 제목을 준다. |
| `error`, `loading` | 기본은 각각 미지정과 false. 오류 문자열이 있으면 최우선으로 alert에 텍스트로 표시한다. 공백만 있으면 ‘데이터를 불러오지 못했습니다.’를 쓴다. 그다음은 ‘불러오는 중…’ 상태다. 두 상태에서는 행 콜백과 표가 비활성화된다. |
| `empty` | 일치하는 행이 없으면 페이지 조작을 숨기고 이 ReactNode를 상태 영역에 표시한다. 기본은 ‘결과가 없습니다.’다. |

`DataTableColumn<T>`의 필수 필드는 고유한 문자열 `id`, 열 이름 `title`, 값 접근자 `accessor(row)`다. ID와 이름은 공백만으로 구성할 수 없다. `DataTableValue`는 문자열, 유한한 숫자, boolean, null 또는 undefined다. 기본 셀은 값을 문자열로 보여 주며 null과 undefined는 비운다. 선택적 `cell(row, value)`는 현재 페이지에서만 호출하며 반환한 ReactNode를 그대로 그린다.

1. 전체 검색은 모든 접근자 값 중 하나라도 검색어를 포함하는 행을 남긴다. 셀 렌더링 결과는 검색하지 않는다.
2. 열 필터는 기본적으로 꺼져 있다. `filter: true`는 해당 열의 부분 문자열을 검색한다. 기본 검색과 필터는 입력 양끝 공백과 대소문자를 무시하고 부분 문자열을 찾는다. 예를 들어 `Σ`는 `ΟΣ`, `ος`, `οσ`에 모두 일치하고 `ss`는 `ß`에 일치한다. 점 없는 `ı`와 `i`는 구분한다. 입력을 정규식으로 해석하지 않으며 언어별 변환은 적용하지 않는다. `filter(row, query)` 함수에는 대소문자를 유지하고 양끝 공백을 제거한 입력을 준다. 빈 조건은 건너뛰고 활성 필터를 모두 만족해야 한다.
3. 기본 순서는 입력 순서다. `sortable: true`인 열의 버튼은 클릭, Enter, Space로 오름차순 → 내림차순 → 해제를 순환한다. 정렬 중인 한 헤더에만 `aria-sort`가 있다. 오름차순은 null과 undefined 동점, boolean, 숫자, 문자열 순이다. 문자열은 UTF-16 코드 단위로 비교한다. 양방향 모두 동점이면 입력 순서를 유지한다.
4. 1페이지부터 표시한다. 검색, 필터, 정렬, 페이지 크기가 바뀌면 첫 페이지로 돌아간다. 행이 줄어 현재 페이지가 사라지면 마지막 유효 페이지로 이동하고 이후 행이 늘어도 보정된 위치를 유지한다.

열 ID의 순서, 정렬 가능 여부나 필터 활성화 여부가 바뀌면 모든 조작 상태를 초기화한다. 배열만 새로 만들어 같은 구조로 넘기면 상태가 유지된다. 로딩, 오류 또는 언마운트로 표가 사라지면 상태도 사라진다.

잘못된 페이지 크기는 RangeError, 빈 열 목록, 잘못된 열 제목·ID, 중복 ID와 유한하지 않은 숫자 값은 TypeError를 던진다. 페이지 크기와 열 정의는 로딩·오류 중에도 검사한다. 표를 그릴 때는 검색에서 제외될 행의 값과 ID도 검사한다. 콜백 예외는 호스트의 오류 경계로 전달된다. `error`는 호스트가 정한 표시용 메시지다. 서버 원문과 비밀을 전달하지 않는다. 콜백은 여러 번 호출될 수 있어 순수해야 하며 행을 변경하면 안 된다. 사용자 입력을 HTML로 해석하는 셀은 만들지 않는다.

## 직접 그리는 목록 · 0.2.0

표의 일부만 바꾸려면 위 `cell`, `empty`, `className`과 아래 CSS 변수를 사용한다. 검색창, 필터, 페이지 이동과 데이터 영역까지 직접 배치할 때는 React 함수 컴포넌트 최상단에서 `useDataTable`을 호출한다. 같은 목록을 여러 모양으로 전환하면서 상태를 유지하려면 공통 부모에서 한 번 호출하고 반환값을 전달한다. 별도로 마운트한 표나 Hook끼리는 상태를 공유하지 않는다.

[BookCards](examples/basic.tsx)는 같은 도서 데이터와 열 정의로 검색창 아래에 제목 필터와 재고 정렬 버튼을 놓고 페이지 번호를 카드 위에 표시한다. 넓은 화면에서는 여러 열, 좁은 화면에서는 한 열이다. 위 `Book`과 `columns`를 사용하는 최소 예는 다음과 같다.

```tsx
import { useDataTable } from "@shared-components/data-table";

function BookList({ books }: { books: readonly Book[] }) {
  const t = useDataTable({ rows: books, columns, getRowId: row => row.id });
  return <>
    <label>도서 검색<input type="search" value={t.search}
      onChange={e => t.setSearch(e.currentTarget.value)} /></label>
    <p role="status">총 {t.total}건 · {t.page} / {t.pageCount} 페이지</p>
    <ul>{t.visibleRows.map(({ key, row }) => <li key={key}>{row.title}</li>)}</ul>
    <button type="button" disabled={t.page === 1} onClick={() => t.setPage(t.page - 1)}>이전</button>
    <button type="button" disabled={t.page === t.pageCount} onClick={() => t.setPage(t.page + 1)}>다음</button>
  </>;
}
```

`rows`, `columns`, `getRowId`와 선택 입력 `pageSize`, `loading`, `error`는 기본 표와 같은 계약이다. 반환 타입은 `DataTableState<T>`다. 상태는 읽기 전용이고 조작 함수는 현재 렌더의 이벤트에 연결한다.

| 반환값 | 연결 방법 |
| --- | --- |
| `status`, `error` | `error` 상태에는 위와 같은 표시용 오류 문구가 있다. 그 밖에는 문구가 undefined다. `loading`과 `error`에서는 행 처리를 건너뛰고 결과와 조작 상태를 비운다. 유효한 조작도 무시한다. 빈 결과는 `ready`이면서 `total === 0`이다. |
| `search`, `setSearch(text)` | 초기값은 빈 문자열이다. 입력 원문을 그대로 연결한다. |
| `filters`, `setFilter(id, text)` | 열 ID로 입력 원문을 읽는다. 예를 들어 `filters.get("title") ?? ""`를 사용한다. 빈 문자열은 해당 항목을 지운다. |
| `sort`, `toggleSort(id)` | 해제 상태는 undefined다. 활성 열의 `id`와 `direction`(ascending 또는 descending)을 읽는다. 필터와 정렬은 각각 해당 기능이 켜진 열 ID만 허용하며 그 외에는 TypeError다. |
| `total`, `page`, `pageCount`, `setPage(n)` | 검색·필터 후 전체 건수, 현재 페이지와 마지막 페이지다. 빈 결과도 페이지는 1 / 1이다. 1부터 마지막까지의 정수 외에는 RangeError다. |
| `visibleRows`, `viewKey` | 현재 페이지의 각 항목은 문자열 `key`, 원본 `row`, 열 순서의 접근자 값 `values`다. Hook은 `cell`을 호출하지 않는다. 원하면 호스트가 `column.cell(row, values[index])`를 렌더한다. 열 구조나 표시 상태가 바뀔 때 하위 입력도 재생성하려면 불투명한 `viewKey`를 뷰의 React key로 쓴다. |

기본 표는 레이블, 네이티브 버튼과 비활성화, 활성 헤더의 `aria-sort`, 오류와 결과 안내를 제공한다. 정렬을 바꿀 때 버튼 포커스를 유지한다. 호스트는 주입한 셀과 화면 전환 시의 포커스를 맡는다. Hook은 DOM, ref, 키보드 이벤트와 읽기 순서를 관리하지 않는다. 직접 그릴 때는 호스트가 레이블과 Tab 순서, Enter·Space 동작, 보이는 포커스와 컨트롤 제거 시 이동 대상, 빈 결과·로딩의 `status`와 오류의 `alert`를 정한다. 카드 예제는 상태 영역에서 정렬 방향을 알리고 현재 페이지 버튼에 `aria-current="page"`를 붙인다. 맞춤 표에서는 정렬 중인 열의 헤더에만 `aria-sort`를 연결한다.

## 스타일과 배포

호스트 스타일에서 예를 들어 `.inventory { --sc-data-table-gap: .75rem; --sc-data-table-padding: .5rem; --sc-data-table-border: #a2abb6; --sc-data-table-accent: #175388; }`로 조정한다. 기본은 간격 1rem, 셀 여백 .625rem, 현재 글자색 테두리와 상속된 정렬 버튼 글자색이다. 테마에 맞춰 대비를 확인한다. CSS는 전용 클래스에 적용한다.

소비자 이미지의 Node 빌드 단계에서 잠금 설치 후 번들링하고 최종 서버에는 정적 JS와 CSS를 함께 배치한다. 실행에 추가 OS·CPU 제약, 드라이버, 관리자 권한, 환경변수, 서비스, 볼륨이나 쓰기 권한이 필요 없다. 컴포넌트는 요청, 타이머, 전역 이벤트 등록과 영속 저장을 수행하지 않는다. 데이터 취득과 요청 취소는 호스트가 담당한다.

## 검증과 업데이트

이 디렉터리에서 Linux, bubblewrap, Python 검증 도구, Node.js 24, npm 11과 Chrome 또는 Chromium을 준비한 뒤 실행한다.

```sh
python ../../../scripts/validate_registry.py --component data_table
python ../../../scripts/verify_components.py --component data_table
python ../../../scripts/verify_portability.py --component data_table
```

첫 명령은 등록 제안 행을 출력한다. 두 번째는 [사용자 이벤트 테스트](tests/data-table.test.tsx)와 [Hook 테스트](tests/hook.test.tsx), 예제를 실행한다. 세 번째는 두 반입 방식 모두 원본과 네트워크를 가린 소비자에서 타입 검사, 번들링과 브라우저 예제 성공을 확인한다. 예제는 페이지를 열고 10초 안에 완료해야 한다.

CSS 선언은 `src/data-table.css.d.ts`에서 이 표의 스타일에만 적용한다. [호스트 타입 회귀 시험](tests/host-css.ts.fixture)은 전역 CSS 선언이 없는 새 소비자에서 두 반입 방식을 각각 확인한다. 위 설치 방법에 따라 `HOST`와 호스트의 tsconfig.json을 준비하고 TypeScript 6.0.3, React 19 타입, `moduleResolution: "bundler"`와 `jsx: "react-jsx"`를 사용한다. 이 디렉터리에서 다음 명령을 실행한다.

```sh
cp tests/host-css.ts.fixture "$HOST/host-css.ts"
(
  cd "$HOST" || exit 1
  echo '{"extends":"./tsconfig.json","compilerOptions":{"noEmit":true,"noUncheckedSideEffectImports":true,"types":["react","react-dom"]},"include":["host-css.ts"]}' > host-css.json
  ./node_modules/.bin/tsc -p host-css.json
)
```

표의 CSS는 정상적으로 해석되고 누락된 호스트 스타일에서만 예상한 오류가 발생하면 검사가 통과한다. 전역 `*.css` 선언이 이 오류를 가리면 TypeScript가 사용하지 않은 `@ts-expect-error`를 보고한다.

[브라우저 비교 시험](tests/browser.mjs)은 소스 복사와 npm 설치 각각에서 위와 같이 준비한 새 호스트를 사용한다. 패키지 방식의 tsconfig.json에는 소스 별칭을 두지 않는다. Chrome 실행 파일은 환경에 맞게 지정한다. Component 디렉터리에서 실행한다.

```sh
cp -R examples tests "$HOST/"
cp tests/consumer.tsx.fixture "$HOST/consumer.tsx"
(
  set -e
  cd "$HOST"
  npm install --ignore-scripts -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2 playwright-core@1.66.0
  echo '{"extends":"./tsconfig.json","compilerOptions":{"noEmit":true,"strict":true,"module":"ESNext","moduleResolution":"Bundler","target":"ES2022","jsx":"react-jsx","noUncheckedSideEffectImports":true,"types":["react","react-dom"]},"include":["consumer.tsx","host-css.ts"]}' > check.json
  ./node_modules/.bin/tsc -p check.json
  CHROMIUM_PATH="$(command -v google-chrome)" node tests/browser.mjs
)
```

1280px와 320px에서 표와 카드의 키보드 경로, 포커스 표시, 접근성 트리, 행 ID·순서·페이지, 데이터 축소와 복원, 빈 결과, 오류·로딩과 중복 ID를 비교한다. 각 폭에서 13개 상태가 일치해야 한다. 실제 화면 읽기 프로그램의 발화는 별도로 확인한다.

검증 조합은 React와 React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, jsdom 31.2.0, Testing Library React 16.3.3과 user-event 14.6.15다. 개발 의존성과 정확한 버전은 [package.json](package.json)과 [잠금](package-lock.json)에 있다. 업데이트 시 공개 타입, 기본값, 예외, peer 범위를 대조하고 독립 환경에서 호스트 시험을 반복한다. 이전 소스 또는 패키지와 호스트 잠금으로 되돌리는 방법은 [배포 이력](RELEASES.md)에 있다.
