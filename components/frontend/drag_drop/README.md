# Drag & Drop 0.1.0

React Web 목록의 순서를 바꾸거나 항목을 다른 그룹으로 옮긴다. `DragDrop`은 마지막에 **이동 요청 한 건**을 보낸다. 같은 화면에서 바로 반영할지, 서버 확인을 기다릴지, 거절할지는 호스트가 정한다. 화면의 목록은 항상 호스트가 전달한 `groups` 순서다.

## 설치

Node.js ≥24, npm 11, React와 React DOM 각각 `^19.0.0` 한 쌍, TSX·ES2022·CSS를 지원하는 번들러가 필요하다. React Web의 Pointer Events, 포인터 캡처와 DOM 레이아웃을 사용한다.

- 기본 소스 복사는 이 디렉터리의 `src/` 전체를 스타일과 선언 파일까지 복사한다. 호스트에서 `npm install --save-exact --ignore-scripts @dnd-kit/react@0.5.4`를 실행하고 TypeScript와 번들러에서 `@shared-components/drag-drop`을 복사한 `src/index.ts`에 연결한다.
- 패키지는 이 디렉터리에서 `npm pack --offline --ignore-scripts`로 만든다. 호스트에서 `npm install --ignore-scripts --strict-peer-deps ./shared-components-drag-drop-0.1.0.tgz`로 설치한다. ESM 진입점은 같은 TS 원본이며 node_modules 안의 TSX와 CSS도 번들에 포함한다. 추가 런타임 의존성은 패키지가 요청한다.

## 한 목록 정렬

```tsx
import { useState } from "react";
import { DragDrop } from "@shared-components/drag-drop";

function Tasks() {
  const [items, setItems] = useState(["초안", "검토", "출시"]);
  return <DragDrop groups={[{ id: "할 일", items }]}
    onDrop={({ itemId, from, to }) => setItems(current => {
      if (current[from.index] !== itemId) return current;
      const next = [...current];
      next.splice(from.index, 1);
      next.splice(to.index, 0, itemId);
      return next;
    })} />;
}
```

`Position`은 `{groupId: string, index: number}`, `Move`는 `{itemId: string, from: Position, to: Position}`이다. 인덱스는 0부터 센다. `from`은 시작 당시 위치다. **먼저 제거한 뒤** `to.index`에 삽입한다. 위에서 초안을 출시 위에 놓으면 목적 인덱스는 2이고 순서는 검토, 출시, 초안이다. 행은 그 번호, 그룹 하단은 맨 끝을 뜻한다. 다른 그룹에 두 행이 있으면 각 행이 0과 1, 맨 끝이 2다. 빈 그룹 전체의 빈칸은 0이다.

## 보드와 정책

```tsx
import { DragDrop, type DragDropProps } from "@shared-components/drag-drop";

function Board({ groups, onDrop }: Pick<DragDropProps, "groups" | "onDrop">) {
  return <DragDrop groups={groups} onDrop={onDrop} className="tasks"
    canMove={({ from, to }) => from.groupId !== "완료" && to.groupId !== "완료"}
    messages={{ handle: id => id + " 카드 이동", empty: "여기에 카드 놓기" }}
    renderItem={({ itemId, position, dragging }) =>
      <article>{itemId} · {dragging ? "이동 중" : position.groupId}</article>}
    renderHandle={({ itemId }) => <span>⠿ {itemId} 카드 이동</span>}
    renderOverlay={({ itemId }) => <strong>카드 · {itemId}</strong>} />;
}
```

```css
.tasks {
  --sc-dd-column: 14rem;
  --sc-dd-gap: 1rem;
  --sc-dd-accent: #305555;
  --sc-dd-surface: #eef8f6;
}
```

`className`은 루트에 추가한다. 열 최소 너비(기본 16rem, 컨테이너 너비 이하), 그룹과 행 간격(.75rem), 버튼·초점·대상 강조색(#174a80), 열 배경(#f2f5f9) 순이다. 빈 공간이 부족하면 열이 줄을 바꾼다. 기본값은 항목 ID, 이동 버튼과 ID 미리보기다. 위 세 함수는 ReactNode를 반환한다. `renderHandle`은 itemId와 원본 position, `renderOverlay`는 itemId와 from을 받는다. 렌더러는 순수하게 작성하고 비대화형 내용을 넣는다. 핸들 이름에 쓰는 ID와 보이는 문구가 일치해야 한다. ID는 화면과 안내에 노출되므로 공개 가능한 값만 쓴다.

실제 버튼, ref, 센서, 조작 설명, 눌림 상태, 초점 표시, 한국어 위치 안내와 접근성 트리에서 제외하는 오버레이는 기본·맞춤 화면에 공통이다. 마크업 전체를 교체하는 Hook은 제공하지 않는다. 호스트는 내용의 접근성, 대비, 번역, 권한, 화면 전환 및 지연 반영 후의 초점을 맡는다.

### 문구와 번역

`messages`는 필요한 문구만 바꾼다. 생략한 항목에는 한국어 기본값이 적용된다. 정적 문구는 공백만 있는 문자열을 허용하지 않는다. 함수는 순수하게 작성하고 비어 있지 않은 문자열을 반환한다. 함수가 빈 문구를 반환하면 기본 안내를 사용한다. 이동 중 번역만 바꾸면 현재 위치와 허용 상태를 새 문구로 다시 읽을 수 있다.

| 속성 | 기본 동작 |
| --- | --- |
| `instructions`, `button` | 단축키 설명과 기본 버튼의 ‘이동’ 문구. renderHandle이 있으면 표시 내용은 해당 슬롯을 쓴다. |
| `handle(itemId)` | 버튼의 접근 가능한 이름. 기본은 항목 ID와 button 문구다. 사용자 정의 이름에는 보이는 문구를 포함한다. |
| `empty`, `end`, `outside` | ‘빈 그룹’, ‘맨 끝’, ‘영역 밖’ |
| `start({itemId, from})`, `move(move, allowed)` | 시작 위치, 후보 위치와 허용·금지 상태. 기본 안내는 1부터 세는 화면 위치를 사용한다. |
| `cancel({itemId, from}, reason)`, `drop(move)` | 취소 사유와 이동 요청 안내. 요청은 저장 성공과 구분한다. |

## 입력과 이벤트

- `groups`와 `onDrop`은 필수다. 그룹 ID는 그룹 사이에서, 항목 ID는 전체 항목 사이에서 고유한 안정적 문자열이다. 두 범위는 독립이다. 빈 배열을 허용한다. 공백뿐인 ID, 중복, 잘못된 배열·콜백·className 타입은 렌더 중 TypeError다. 호스트에서 입력과 오류 경계를 준비한다.
- 마우스나 터치로 핸들을 누른 뒤 놓는다. 핸들에서 터치 스크롤은 꺼진다. 키보드는 Tab으로 핸들에 도달한 뒤 Space로 시작·요청, ↑↓로 한 칸 이동, ←→로 입력 순서상 인접 그룹 이동, Escape나 이동 중 Tab으로 취소한다. 그룹을 바꿀 때는 기존 위치를 목적지 마지막 삽입 위치 이내로 제한한다. 두 센서 모두 이미 소비된 키와 입력 조합 중 키는 무시한다. Space를 누른 뒤 엔진이 시작을 알리기 전에 핸들에서 초점이 떠나면 세션을 열지 않고 외부 초점을 유지한다. 같은 포인터를 놓거나 활성 핸들에서 Space를 눌러야 요청할 수 있다.
- `onStart({itemId, from})` 한 번 뒤 유효한 후보마다 `canMove(move)`를 평가한다. 생략하면 허용하고 지정하면 동기 반환값 true만 허용한다. 예외도 금지다. 같은 위치와 허용 상태가 연속하면 `onMove({move, allowed})`를 반복하지 않는다. 영역 밖으로 나갔다 돌아오면 새 후보다. 마지막 후보 통지에서 동기적으로 바뀐 순서와 정책도 요청 직전에 다시 검사한다. 허용과 금지 어느 쪽으로 바뀌어도 변경을 한 번 더 알린다. 이 통지로 정책이 다시 바뀌면 순환 통지를 피하고 가장 최근 정책으로 종료한다. 나중에 도착하는 변경이나 저장 결과는 호스트가 처리한다.
- 이동 가능하면 `onDrop(move)`, 나머지는 `onCancel({itemId, from, reason})`으로 한 번 종료한다. 사유는 정책 거부 `denied`, 영역 밖 `outside`, 제자리 `unchanged`, 대상 삭제 등 그룹·항목 ID나 순서 변경 `changed`, 명시 취소·포인터 취소·캡처 소실·핸들 초점 이탈·창 크기 변경 `cancelled`다. 같은 ID와 순서의 새 배열은 유지된다. 초점은 해당 핸들, 첫 남은 핸들, 루트 순으로 복귀한다. 다른 입력란이나 핸들로 나가면 새 초점과 해당 키의 기본 동작을 보존한다. 언마운트는 통지와 초점 이동 없이 정리한다.
- 통지의 반환값은 사용하지 않는다. 정책은 순수 함수로, 통지는 예외 없이 작성한다. 호스트가 최신 데이터에서 출발 항목과 목적지·권한을 재검사하고 다음 props로 반영한다. 서버 저장·거절 안내와 중복 방지는 호스트 책임이다. 자동 재시도나 취소에 따른 외부 작업 취소는 없다.

## 엔진과 운영 경계

[공식 React 가이드](https://dndkit.com/react/quickstart)의 `@dnd-kit/react` 0.5.4는 MIT, React와 DOM 18 또는 19를 지원한다. 2026-12-12 게시본의 manifest와 LICENSE를 확인했다. 브라우저의 파일 드롭과 구분되는 터치·키보드 센서, 대상 등록과 충돌, 피드백 레이어를 함께 제공한다. [hello-pangea/dnd](https://github.com/hello-pangea/dnd)도 목록과 React 19를 지원한다. 이 구현은 엔진의 낙관적 재배치를 끄고 빈 그룹 자체를 별도 대상으로 등록하며, 포인터를 놓은 실제 위치와 키보드의 논리적 위치에 같은 정책을 적용할 수 있어 dnd kit를 사용한다.

[보안 페이지](https://github.com/clauderic/dnd-kit/security)에 버전별 지원 기간이 명시되지 않았다. 0.x 엔진의 기본 플러그인 순서에서 Feedback만 선택하고 한글 안내를 제공한다. 전이 의존성도 호스트 잠금에 고정한다. 갱신 시 플러그인 순서, 캡처와 포커스 정리, 두 반입, 보안 공지와 `npm audit --omit=dev`를 다시 확인한다. 검증 잠금의 dnd kit 6종과 signals-core는 MIT, tslib는 0BSD다. 번들 배포 때 저작권 및 라이선스 고지를 보존한다.

항목과 그룹 전체를 렌더링한다. 등록 요소와 순서 스냅샷의 메모리, 순서 대조와 대상 탐색 비용은 그룹·항목 수에 비례한다. 한 인스턴스는 이동 하나와 최근 후보·상태 문구만 보관한다. 종료 시 캡처와 동작 중 리스너를 해제한다. 핸들 바인딩과 엔진의 공용 터치 리스너 및 스타일은 해당 사용자들이 해제될 때 정리된다. 통신·영속 저장·전역 테마 변경은 없다. 단일 문서 안의 보이는 목록을 대상으로 하며 포인터 자동 스크롤, 가상 목록, 외부 파일, Canvas, 그래프, 공동 편집과 React Native는 지원하지 않는다.

## 검증과 복원

저장소의 이 디렉터리에서 실행한다. `component.yaml`은 공개 서명, `RELEASES.md`는 기준 커밋과 복원 정보를 담는다. 예제·시험·이력은 npm 배포 대상에서 제외된다.

```sh
python ../../../scripts/validate_registry.py --component drag_drop
python ../../../scripts/verify_components.py --component drag_drop
python ../../../scripts/verify_portability.py --component drag_drop
```

`examples/basic.tsx`는 순서를 실제 바꾸는 목록, `examples/board.tsx`는 상태를 재검사하고 반영하는 카드 보드다. 각 파일의 `verify()`는 빈 `#root`에서 개별 실행한다. `tests/drag.test.tsx`는 잘못된 구성, ID와 슬롯, Tab과 입력 조합을 확인한다. 실제 조작 검사는 소스·패키지별 새 외부 호스트에 위 설치를 적용하고 `examples/`, `tests/consumer.tsx`, `tests/browser.mjs`를 같은 구조로 복사해 실행한다. 호스트의 tsconfig.json은 strict, noEmit, ES2022, ESNext, Bundler, react-jsx를 사용한다. 소스 방식에서는 위 공개 이름을 paths로 지정한다.

```sh
npm install --ignore-scripts --strict-peer-deps -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2 playwright-core@1.66.0
npm ci --ignore-scripts --strict-peer-deps
npm ls --all
npm exec --offline -- tsc
node tests/browser.mjs
```

시스템 Chrome은 `CHROMIUM_PATH`로 지정한다. 시험은 127.0.0.1 임의 포트에서만 제공한다. 320px와 1280px, 세 입력, 기본·카드의 취소와 적용, ID가 겹치는 동결 데이터에서 빈 그룹 이동, 정책 변경과 오류, 삭제·순서 변경, 접근성 트리, 초점, 캡처, 해제 후 전역 리스너를 검사한다. 시작 전후 외부 초점 이동·인접 인스턴스, IME 키, 창 크기 변경, 마지막 포인터 해제에서 정책 허용·철회, 표시 대상, 번역 교체와 open ShadowRoot도 확인한다. Shadow DOM에서는 호스트가 해당 루트에 스타일을 포함한다. 실험한 크기는 인스턴스당 최대 3그룹·3항목이다. 물리 터치 기기, 화면 읽기 프로그램과 대규모 부하는 검증하지 않았다.
