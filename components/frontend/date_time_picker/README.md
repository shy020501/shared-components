# Date & Time Picker 0.1.0

여행 날짜나 이용 가능 기간을 고르고 **적용**할 때만 호스트에 알린다. 날짜와 로컬 시각을 서로 독립된 문자열로 보관할 수 있다.

```tsx
import { useState } from "react";
import { DateTimePicker } from "@shared-components/date-time-picker";

function Departure() {
  const [date, setDate] = useState<string | null>("2024-02-28");
  const [time, setTime] = useState<string | null>("09:30");
  return <>
    <DateTimePicker label="출발일" value={date} onChange={setDate} />
    <DateTimePicker mode="time" label="출발 시각" value={time} onChange={setTime} />
  </>;
}
```

출발일을 열고 →, Enter, 적용을 차례로 누르면 `setDate("2024-02-29")`가 한 번 호출된다. 출발 시각은 `09:30`으로 남는다. [기본 예제](examples/basic.tsx)는 시각도 12:34로 변경한다.

## 반입

Node.js 24 이상, npm 11, React와 React DOM 각각 `^19.0.0` 한 쌍을 사용한다. TypeScript strict, ESM, TSX와 CSS를 처리하는 웹 번들러가 필요하다. 브라우저 DOM과 Intl, 표준 time 입력을 사용한다. 별도 환경변수·라우터·스토리지·서비스나 쓰기 권한은 필요 없다.

- 기본 방식은 [src](src) 전체 복사다. CSS와 같은 이름의 선언 파일, 라이선스 고지도 포함한다. 패키지 이름을 복사한 `index.ts`에 매핑하거나 그 파일에서 상대 경로로 가져온다. 호스트에 `npm install --ignore-scripts --save-exact react-aria-components@1.23.0 @internationalized/date@3.12.4`로 추가한다.
- npm 방식은 이 디렉터리에서 `npm pack --offline --ignore-scripts`로 만들고 호스트에 `npm install --ignore-scripts ./shared-components-date-time-picker-0.1.0.tgz`로 설치한다. 두 날짜 의존성은 함께 설치된다. 번들러에서 패키지의 TSX 원본 변환을 허용한다.
- [반입 절차](../../../docs/usage/INTEGRATION_GUIDE.md#6-react-web-소스와-npm-패키지)에 따라 호스트 잠금을 보존하고 `npm ls react react-dom @internationalized/date --all`로 중복을 확인한다. 두 방식 모두 공개 값은 `DateTimePicker`, 타입은 `DateTimePickerProps`다.

## 값과 편집

`label`은 비어 있지 않은 문자열이다. `value`와 `onChange`는 필수이며 [모드별 서명](component.yaml)을 따른다. 모든 모드에서 `null`은 선택 없음이다.

| mode | value와 onChange 인자 | 기본 표시와 경계 |
| --- | --- | --- |
| `date` (기본) | `"YYYY-MM-DD"` | 그레고리력 0001-01-01부터 9999-12-31까지. 해당 로케일의 중간 길이 날짜 |
| `range` | `{ start: string, end: string }` | 같은 형식의 두 날짜. 양 끝을 포함하고 같은 날도 허용한다. 두 날짜 사이에 – 를 표시한다. |
| `time` | `"HH:mm"` | 00:00부터 23:59까지 1분 단위. 버튼에는 24시간제로 표시한다. 편집 중 표시는 브라우저와 OS 설정에 따른다. |

- `min`과 `max`는 해당 모드의 단일 필드 문자열로 양쪽을 포함한다. 생략한 쪽에는 위 전체 범위를 쓴다. `isDisabled(value)`는 날짜 또는 시각 하나를 받고 true인 값을 제외한다. 생략하면 추가 제한이 없다. 기간 내부도 하루씩 검사한다. 0001년 이전과 9999년 이후의 주간 여백은 빈칸으로 남기고 isDisabled와 renderDay에 전달하지 않는다.
- 열면 제어 값에서 초안을 만든다. 날짜 값이 없으면 브라우저의 오늘을 허용 경계로 조정해 연다. 기간은 첫 클릭으로 시작일을 정하고 다음 클릭으로 종료일을 정한다. 역순이나 중간 비활성일이 있으면 시작일을 유지하고 오류를 알린다. 종료일을 다시 선택하거나 초기화한다. 양 끝이 정해진 뒤 다시 선택하면 새 기간이 시작된다.
- 초기화는 초안만 null로 바꾼다. 적용하면 닫고 같은 값이어도 한 번 알린다. 호스트가 다음 value로 반영해야 확정된다. 취소, Escape, 열린 버튼 재클릭과 언마운트는 초안을 버린다. 바깥 클릭으로 자동 적용하지 않는다.
- mode, value의 필드, min, max 또는 isDisabled 함수 참조가 바뀌면 닫고 초안을 버린다. 시작일과 종료일은 객체를 재사용해도 렌더마다 필드로 비교한다. 같은 날짜 쌍의 새 객체를 전달하면 편집 상태를 유지한다. 조건은 순수 동기 함수로 만들고 정책이 바뀔 때만 참조를 바꾼다. 호스트가 저장과 서버 측 재검증을 맡는다.
- 잘못된 모드·로케일·레이블·옵션 타입은 TypeError, 형식이 틀리거나 역순인 제약은 RangeError다. 잘못된 초기값, 불완전한 기간, 유효하지 않은 시각, 비활성 값은 적용을 막고 안내한다. 새로 선택하거나 초기화해 복구한다. 시각을 일부만 입력하거나 직접 비우면 미완성으로 보고 적용을 막는다. 처음부터 비어 있는 null이나 초기화로 지정한 null은 적용할 수 있다. 시각 초안은 상위 폼의 네이티브 제약 검사와 제출 데이터에 참여하지 않는다. 호스트는 확정된 value를 제출한다. 호스트 함수의 예외와 렌더 결과는 호스트가 관리한다.
- 날짜는 CalendarDate의 연·월·일로 비교하고 직렬화한다. 셀 이름과 선택 안내를 표시할 때 UTC를 고정 기준으로 써서 Pacific/Apia에서도 2011-12-30을 보존한다. 오늘은 렌더 시점의 브라우저 현지 날짜다. 자정 갱신 타이머는 없다. 뉴욕의 DST 공백 02:30과 중복 01:30도 시계 필드 그대로다. 특정 순간을 정하려면 호스트가 날짜와 시간대, 공백·중복 정책을 별도로 적용해야 한다. 오프셋·초·순간 변환, 반복과 예약은 제공하지 않는다.

## 맞춤 기간

```tsx
function Period() {
  const [value, setValue] = useState<{ start: string; end: string } | null>(null);
  return <DateTimePicker mode="range" locale="en-US" className="trip"
    label="Trip" value={value} onChange={setValue}
    min="2024-02-28" max="2024-02-29"
    renderDay={({ date, selected }) => <strong>{date.slice(-2)}{selected && "·"}</strong>}
    renderButton={({ action }) => action === "apply" ? <b>Confirm trip</b> :
      <span aria-hidden="true">{{ open: "▾", clear: "×", cancel: "↩", previous: "‹", next: "›" }[action]}</span>}
    format={({ start, end }) => start + " / " + end}
    renderLayout={({ picker, actions }) => <section>{actions}<hr />{picker}</section>} />;
}
```

[확장 예제](examples/extended.tsx)에서 28일과 29일을 고르면 위쪽 적용 버튼으로 `2024-02-28 / 2024-02-29`를 확정한다.

| 선택 속성 | 기본값과 교체 범위 |
| --- | --- |
| `locale` | 기본 `ko-KR`, 추가 `en-US`. 이름·버튼·날짜 표시·안내에 적용한다. |
| `className` | 기본 추가 클래스 없음. 루트에만 붙는다. 예를 들어 `.trip { --sc-dtp-accent: #673883 }`로 열기 문구와 선택일·적용 배경을 바꾼다. 기본값은 `#115698`이다. |
| `renderDay` | 기본 일 번호. `{ date, selected, disabled, today }`에서 date는 날짜 문자열이고 나머지는 boolean이다. 범위 내부도 선택으로 표시한다. |
| `renderButton` | 기본 지역화 문구. `{ action }`은 open, apply, clear, cancel, previous, next 중 하나다. 열기 버튼의 레이블과 확정 값은 남는다. 접근성 이름은 화면에 표시된 순서로 읽고 맞춤 내용 뒤에 지역화한 동작 이름을 덧붙인다. 장식용 아이콘에는 aria-hidden을 지정한다. |
| `format` | 유효한 비어 있지 않은 값과 locale을 받아 버튼과 초안 안내용 문자열을 반환한다. 기간 객체는 복사본이다. 원본 필드와 셀 이름은 유지한다. |
| `renderLayout` | 기본 picker 다음 actions. 입력·안내를 담은 picker와 초기화·취소·적용이 담긴 actions를 각각 한 번 같은 루트 안에 렌더한다. |

세 render 함수는 ReactNode를 반환한다. 셀과 버튼에는 비대화형 내용만 넣는다. 호스트가 번역·명도 대비·주입 콘텐츠의 안전성, 배치 변경 후 시각 순서와 Tab 순서, 페이지 이동 후 초점을 책임진다. 내부 선택자, 이벤트, ref를 덮어쓰지 않는다. 별도 Headless API는 없다.

달력은 방향키로 하루·한 주, PageUp·PageDown으로 한 달씩 이동한다. Enter 또는 Space로 선택한다. Tab과 Shift+Tab은 배치 순서대로 이동한다. 열면 달력의 활성 날짜 또는 시각 입력에 초점이 간다. 직접 닫거나 초점이 있는 입력을 외부 값 교체로 제거하면 열기 버튼으로 돌아온다. 교체 전에 다른 위젯이나 호스트 입력으로 옮긴 초점은 유지한다. 비모달 영역이며 다른 입력으로 이동할 수 있다. 날짜 이름·비활성 상태·단일 선택의 gridcell 상태·범위 버튼의 눌림 상태와 상태 안내는 컴포넌트가 유지한다.

## 의존성, 비용과 해제

[React Aria Calendar](https://react-aria.adobe.com/Calendar)는 셀 교체와 지역화, 접근성·키보드 이동을 제공한다. 범위는 같은 달력의 두 활성화를 입력 순서대로 검사해 자동 정렬과 임의 단축을 방지한다. [CalendarDate](https://react-aria.adobe.com/internationalized/date/CalendarDate)가 날짜 유효성·계산을 담당한다. 시각은 표준 입력을 쓴다. 두 직접 패키지는 Adobe React Spectrum이 관리하며 Apache-2.0이다. [보안 신고 절차](https://github.com/adobe/react-spectrum/security)가 있으며 버전별 지원 종료일은 확인되지 않았다. 갱신 시 공지, 잠금과 전이 의존성, [라이선스 고지](src/THIRD_PARTY_LICENSES.txt)를 다시 확인하고 최종 배포에도 보존한다.

한 달과 편집 중인 초안 하나를 유지한다. 비활성 조건이 있는 기간 검사의 시간은 일수에 비례하고 추가 공간은 일정하다. 긴 기간에는 호스트가 업무상 min·max를 정하고 일별 콜백에서 I/O를 피한다. 검증한 실제 조작은 단일 월과 인접 월·연도 이동 위주다. 여러 해를 전부 일별 검사하는 응답 시간은 보장하지 않는다.

취소·교체·적용으로 입력과 초안을 제거하고 언마운트로 인스턴스 참조를 해제한다. 자체 전역 구독·타이머·네트워크 요청은 없다. React Aria의 입력 방식 감지, 공용 스타일과 라이브 안내 영역은 같은 문서의 다른 소비자와 공유한다. 날짜·월 안내 문구는 잠시 남을 수 있으며 설치 버전에서 약 4~7초 뒤 사라진다. 개별 컴포넌트가 문서 공유 자원을 제거하지 않는다.

## 검증

저장소 루트에서 실행한다.

```sh
python scripts/validate_registry.py --component date_time_picker
python scripts/verify_components.py --component date_time_picker
python scripts/verify_portability.py --component date_time_picker
```

기본 예제의 verify가 확장 예제도 실행한다. 별도 상호작용 시험은 각 반입을 마친 외부 호스트에 tests를 복사하고 TS의 paths와 번들러가 같은 공개 이름을 보도록 구성한다. 저장소의 검증 도구 잠금으로 설치한 esbuild와 playwright-core를 쓰는 위치에 [browser.mjs](tests/browser.mjs)를 복사한다. 원본과 외부망을 가리고 호스트 루트에서 CHROMIUM_PATH에 Chrome 실행 파일을 지정해 `node`로 해당 파일을 실행한다. 호스트의 [demo.tsx](tests/demo.tsx)를 묶어 로컬 임의 포트에서 키보드·마우스·터치 입력과 접근성 트리, 반복 해제 결과를 검사한다. 시각 분할 입력과 폼 제출, 같은 범위 객체의 필드 변경, 외부 입력의 초점 유지, 슬롯의 표시 문구와 접근성 이름도 대조한다. Chromium 터치 에뮬레이션이며 실제 모바일 단말·보조기기 지원은 별도 확인이 필요하다.
