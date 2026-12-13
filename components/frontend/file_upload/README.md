# File Upload · 0.1.0

파일 선택과 Drop을 한 대기열로 처리한다. 호스트가 파일 하나를 전송할 함수를 주면 `FileUpload`가 등록 검사, 대기 순서, 동시 실행 수, 진행 표시와 취소·재시도·제거를 맡는다. [공개 타입](src/types.ts)과 [명세](component.yaml)에서 전체 입력과 이벤트를 확인할 수 있다.

## 먼저 사용하기

```tsx
import { FileUpload, type UploadOptions } from "@shared-components/file-upload";

const send: UploadOptions<number>["upload"] = async (file, { signal }) => {
  const response = await fetch("/upload", { method: "POST", body: file, signal });
  if (!response.ok) throw Error("upload");
  return response.status;
};

export function Attachment() {
  return <FileUpload upload={send} />;
}
```

호스트의 `/upload`가 파일 본문을 받고 성공 응답을 보내면 **전송 중 · 진행률 미상**이 **완료**로 바뀐다. 실패하면 재시도할 수 있다. 기본은 단일 파일이다. 새 파일이 거부되면 기존 파일과 전송은 그대로 유지된다. 유효한 새 파일은 기존 항목을 교체한다.

서버 없는 [실행 예제](examples/basic.tsx)의 `verify()`는 기본 목록과 직접 그린 카드에서 각각 4바이트 파일을 선택하고 성공 값을 확인한다. 실제 전송은 [로컬 시험용 호스트](examples/transport.tsx)처럼 주입한다. 호스트가 응답 상태를 검사하고 **서버에서 권한, 실제 바이트 수와 내용, 저장 정책을 재검증**해야 한다. 이름·확장자·브라우저의 MIME 및 클라이언트 검사는 사용자 안내용이다.

## 선택과 전송 정책

```tsx
<FileUpload upload={send} multiple maxFiles={4} maxBytes={2_000_000}
  accept=".pdf,image/png" concurrency={2} className="attachments"
  validate={file => file.size === 0 ? "empty" : null}
  isDuplicate={(file, existing) => file.name === existing.name}
  renderFile={row => <small>{row.attempt}차 전송</small>}
  onResult={event => {
    if (event.status === "success") recordReceipt(event.id, event.attempt, event.value);
  }}
/>
```

`recordReceipt`는 호스트의 완료 처리 함수다. 디자인은 루트 클래스에서 `.attachments { --sc-upload-accent: #235147; }`처럼 지정한다. 기본 클래스와 보충 내용은 없다. 유일한 공개 CSS 변수 `--sc-upload-accent`는 선택 영역 테두리·진행 막대·키보드 초점에 사용하며 기본은 `#2257a1`이다. 대비를 유지한다. `renderFile(item)`은 이름 아래에 비대화형 ReactNode를 더하는 순수 함수다. 내부 선택자나 순서에 의존하지 않는다.

| 입력 | 생략 시 동작과 명시 값 |
| --- | --- |
| `multiple`, `maxFiles` | 기본 false. 단일에서는 첫 후보만 검사하고 나머지는 모두 개수 초과다. true이면 기본 10개, 명시한 양의 안전 정수까지 보유한다. 실패·취소·완료도 제거 전까지 센다. |
| `maxBytes` | 기본 무제한. 0 이상 안전 정수이며 경계를 포함한다. 0이면 빈 파일만 허용한다. |
| `accept` | 기본 제한 없음. 쉼표로 나눈 확장자·MIME·유형 와일드카드를 대소문자 구분 없이 하나라도 만족해야 한다. 예를 들어 `.tar.gz,text/plain,image/*`에서 MIME이 비면 확장자만 일치할 수 있다. |
| `isDuplicate(file, existing)` | 기본은 이름·크기·lastModified가 모두 같은 보유 파일이 있는지 비교한다. 직접 지정하면 기존 파일별로 true일 때 중복이다. |
| `validate(file)` | 기본 추가 검사 없음. 동기 함수가 null을 반환해야 승인한다. 거부 시 민감 정보가 없는 업무 코드 문자열을 반환한다. |
| `concurrency` | 기본 2, 양의 안전 정수. 승인 순으로 자동 시작하며 재시도는 대기열 끝으로 간다. |

잘못된 개수·크기·동시성은 단일 모드에서도 RangeError, 잘못된 형식·함수·클래스 설정은 TypeError로 렌더 중 거부한다. 검사는 순서대로 개수, 크기, 형식, 중복, 업무 조건을 적용한다. 첫 거부마다 `onReject({ file, code })`를 한 번 호출한다. 코드는 각각 `count`, `size`, `type`, `duplicate`, 호스트 코드이며 검사 예외와 잘못된 반환은 `validation`으로 처리한다. 업무 코드가 내장 코드와 같아도 `onReject`에는 그대로 전달한다. 기본 UI와 카드에서는 업무 코드를 직접 출력하지 않고 검사 실패로 안내한다. 검사 함수는 순수해야 한다.

- `upload(file, { id, attempt, signal, report })`는 원본 File과 독립 AbortSignal을 받아 Promise를 반환한다. ID는 마운트된 큐 안에서만 고유하다. 재시도는 ID를 유지하고 1부터 시작한 시도 번호를 올린다. 서버의 멱등 키는 호스트가 별도로 정한다.
- `report(null)`은 미상, `report(0)`부터 `report(100)`은 유한한 백분율이다. 범위 밖 보고는 무시한다. 100에서도 Promise 성공을 기다린다. 성공한 행은 진행률 100과 결과 `value`를 갖는다. 전송 예외·거절·Promise 누락은 `failed`와 안전한 코드 `upload`로 바뀐다.
- `onResult`는 등록된 시도당 한 번 `id`, `attempt`와 함께 `success/value`, `failed/code` 또는 `cancelled/reason`을 받는다. 취소 사유는 직접 취소와 아래 효과 정리에 의한 중단 `cancel`, 제거 `remove`, 단일 교체 `replace`다. 이미 끝난 시도는 다시 알리지 않는다. 해제 시에는 통지 없이 중단한다. 등록 전 거부도 결과에 포함하지 않는다. 두 통지 함수의 반환은 무시하며 동기 예외도 큐를 막지 않는다. 비동기 후처리 오류는 호스트가 처리한다.
- 새 정책은 다음 등록부터 적용한다. 기존 항목은 재검사하지 않는다. 다중에서 단일로 바꾸면 다음 승인 때 기존 행 전체를 교체한다. 미완료 행을 한꺼번에 무효화하고 중단한 뒤 `replace` 결과를 알리는 동안 기존 행을 유지한다. 이때 교체 대상의 재시도·취소·제거는 무시한다. 통지가 끝나면 기존 행을 비우고 새 파일을 등록한다. 새 동시성 한도로 줄일 때 진행 중 작업은 유지한다. 전송은 시작 시점, 통지는 전달 시점의 함수를 쓴다. 업무 대상이 바뀌면 React `key`로 큐를 새로 마운트한다.

## 직접 그리는 카드

```tsx
import { useFileUpload } from "@shared-components/file-upload";

function Picker() {
  const queue = useFileUpload({ upload: send, multiple: true });
  return <div {...queue.dropProps}>
    <label>첨부 파일<input {...queue.inputProps} /></label>
    <div role="alert">{queue.rejections.map(r =>
      <p key={r.id}>{r.name} · 검사 실패</p>)}</div>
    {queue.items.map(row => <article key={row.id}>
      <div role="status">{row.file.name} · {row.status} · {row.progress ?? "미상"}</div>
      {(row.status === "queued" || row.status === "uploading") &&
        <button type="button" onClick={() => queue.cancel(row.id)}>취소 {row.file.name}</button>}
    </article>)}
  </div>;
}
```

위 코드는 연결 부분만 보여 준다. [Cards 전체 예제](examples/basic.tsx)는 썸네일, 거부 사유, 재시도와 제거, 초점 복귀를 포함한다. 두 UI는 같은 훅을 사용하며 호출마다 독립된 큐가 생긴다.

- `inputProps`는 실제 file input에, `dropProps`는 div에 모두 펼친다. 선택 후 입력을 비워 재선택을 허용한다. 파일 Drop에서는 가장 안쪽 영역이 기본 탐색과 이벤트 전파를 막는다. 그 영역에서 거부한 파일은 바깥 큐로 보내지 않는다. 이미 처리한 Drop과 파일 없는 Drop은 무시한다. 별도 이벤트를 추가하면 기존 핸들러와 합성한다. `add(files)`에는 유한한 Iterable&lt;File&gt;을 전달한다. 파일이 아닌 값이 섞인 호출은 등록 전에 TypeError로 거부한다.
- `items`는 원본 파일을 포함한 읽기 전용 행 목록이다. `rejections`는 가장 최근 추가에서 거부된 파일의 이름 `name`, 사유 `code`, 거부별 고유 `id`와 출처 `source`를 보유한다. 출처는 업무 검사의 반환이면 `host`, 내장 검사나 검사 예외이면 `builtin`이다. 파일 자체는 보관하지 않는다. 같은 입력을 반복해도 새 거부 ID를 키로 사용해 라이브 영역을 갱신한다. `cancel(id)`은 queued·uploading, `retry(id)`는 failed·cancelled에서만 동작한다. 재시도는 진행률을 null로 초기화한다. `remove(id)`는 미완료 시도를 취소하고 행을 지운다. 없는 ID와 부적합한 상태에서는 아무 일도 일어나지 않는다. 조작 함수의 반환은 void다.
- 기본 UI는 선택기 이름·설명, 상태와 오류 안내, 키보드 버튼, 줄바꿈과 가시적 초점을 제공한다. 같은 이름의 파일이 여러 개면 화면의 파일명과 조작 이름에 파일 ID를 함께 표시한다. 취소와 재시도 간에는 버튼에 초점을 유지하고 초점이 있던 버튼이 사라지면 선택기로 돌린다. 호스트가 카드 마크업을 맡으면 이 동작과 번역, Drop 대체 입력, 페이지 이탈 후 초점까지 구현한다. 카드가 만든 PNG 객체 URL도 교체·제거·해제 때 카드가 회수한다.

## 운영 비용과 수명

화면을 일시적으로 숨길 때와 실제로 제거할 때의 동작이 다르다. 조작 함수는 표시 중에 사용한다. 최초 표시나 복귀 시 자식의 레이아웃 효과가 훅의 효과보다 먼저 `add`를 호출할 수 있다. 이때 뒤따른 부모의 추가까지 커밋 직후 마이크로태스크에서 호출 순으로 처리한다. 단일 선택에서는 나중에 승인된 파일이 남는다. 이때까지 화면이 연결되지 않으면 보류한 입력을 버린다.

StrictMode가 같은 커밋 안에서 효과를 다시 실행할 때는 아직 처리하지 않은 첫 입력과 재실행 입력을 배치별로 한 번씩 대응한다. 파일 수와 순서가 같고 각 위치의 이름·크기·lastModified가 같으면 최초 배치를 사용한다. 이 비교로 본문 차이는 알 수 없다. 별도 `isDuplicate`를 제공하면 같은 File 참조끼리만 대응하고 다른 참조는 호스트의 검사를 거친다. 한 번만 전달한 배치와 일치하지 않는 추가 호출도 원래 순서대로 처리한다. 일반 `add` 호출과 별도 커밋의 화면 복귀에는 보유 행을 기준으로 중복을 검사한다.

| React에서 일어난 일 | 큐 동작 |
| --- | --- |
| Suspense가 기존 화면의 레이아웃 효과만 분리 | 진행 중인 전송과 행을 유지한다. 새 전송과 결과 통지는 보류한다. 숨김 중 끝난 성공·실패는 복귀 시 원래 ID·시도 번호로 한 번 알린다. |
| Activity 숨김 등으로 일반 효과까지 정리 | 진행 중이던 시도만 중단한다. 같은 상태로 복귀하면 그 결과를 `cancelled/cancel`로 한 번 알린다. 이전 완료 행과 대기 순서를 유지하고 중단한 파일은 명시적으로만 재시도한다. |
| 화면 복귀 | 새 전송에는 복귀 시 커밋된 설정과 남은 슬롯을 사용한다. 숨기는 동안에도 전송을 계속해야 한다면 호스트가 경계 바깥에서 훅을 소유한다. |
| 실제 언마운트 | 숨겨진 화면을 포함해 보류 결과를 전하지 않는다. 미완료 전송을 중단하고 행·파일 참조를 놓는다. |

전송과 저장은 호스트 책임이다. 시도별 신호의 중단 사유는 `AbortError`다. 신호를 실제 요청에 연결하고 종료 시 타이머·진행 리스너를 해제한다. 취소는 즉시 결과에 반영되며 늦은 진행·완료·실패는 무시한다. **실행 슬롯은 전송 Promise가 실제로 끝날 때만 반환한다.** 신호를 무시하고 종료하지 않으면 슬롯과 호스트의 참조가 계속 남을 수 있다. 호스트는 시간 제한과 취소 후 서버 정리를 구현한다. 중단으로 이미 처리한 서버 작업이 되돌아가지는 않는다. 자동 재시도, 재개 프로토콜, 영속 저장과 항목 이동은 지원하지 않는다.

파일 본문을 읽거나 복제하지 않는다. 보유 행마다 File 참조와 상태, 성공 시 결과 하나를 보관한다. 직접 주입한 결과의 크기와 호스트가 보관한 스냅샷도 비용에 포함한다. 행은 제거·교체·해제 때 버린다. 한 번의 입력은 파일 수만큼 참조를 모으고 거부 안내도 입력 수에 비례한다. 중복 비교는 후보당 보유 행 수에 비례한다. 큰 입력에는 호스트가 접수량·크기·진행 보고 빈도를 제한한다.

## 반입과 검증

Node ≥24, npm 11, React와 React DOM 각각 `^19.0.0` 한 쌍, ES2022·TSX·CSS를 처리하는 번들러와 File·AbortController·DOM을 지원하는 React Web 환경이 필요하다. 별도 OS·CPU, 환경 변수, 로컬 쓰기 권한이나 시스템 서비스는 요구하지 않는다. 브라우저 클라이언트에서만 렌더한다. 서버 프리렌더링(SSR), React Native와 Expo는 지원하지 않는다. React 19.3.1에서 StrictMode 효과 재실행, Suspense와 Activity를 검증했다. Activity를 제공하지 않는 React 버전에서도 컴포넌트 자체는 이 API를 요구하지 않는다.

1. 기본은 `src/` 전체를 복사하고 `@shared-components/file-upload`를 복사한 `index.ts`에 매핑한다. CSS와 선언 파일을 포함한다.
2. 또는 이 디렉터리에서 `npm pack --ignore-scripts` 후 호스트에 `npm install --ignore-scripts ./shared-components-file-upload-0.1.0.tgz`로 설치한다. 패키지 내부 TSX와 CSS도 번들링한다.

브라우저의 표준 입력·DataTransfer·AbortController가 선택과 중단을 지원하므로 별도 전송·드래그 라이브러리가 필요 없다. 공통화한 부분은 등록 정책과 시도별 경합 처리다. 실제 검증한 React·DOM 19.3.1은 MIT이며 호스트가 라이선스 고지와 패치 관리를 맡는다. 잠금 설치 후 `npm ls --all`과 `npm audit --omit=dev`로 설치 트리와 알려진 문제를 확인한다. 장기 보안 지원은 가정하지 않는다.

[명세](component.yaml)의 세 명령으로 개별 검증한다. [실제 상호작용 시험](tests/browser.mjs)은 독립 호스트에서 두 방식마다 다음과 같이 실행한다.

1. 외부 빈 디렉터리에 호스트의 React·DOM과 타입을 준비하고 위 방식 중 하나로 반입한다. Activity를 사용하는 시험 호스트에는 React·DOM 19.3.1을 쓴다. 시험용 TypeScript 6.0.3, esbuild 0.28.2, playwright-core 1.66.0을 설치한다. `examples/` 전체와 `tests/browser.mjs`를 각각 호스트의 `examples/`, `browser.mjs`로 복사한다.
2. 호스트 tsconfig에 strict, noEmit, ES2022, ESNext, Bundler 해석과 react-jsx를 지정한다. 원본과 외부망을 차단한 환경에서 아래 명령을 실행한다. `CHROMIUM_PATH`로 Chrome 실행 파일을 지정할 수 있다.

```sh
./node_modules/.bin/tsc -p tsconfig.json
./node_modules/.bin/esbuild examples/transport.tsx --bundle --jsx=automatic --minify --outdir=dist
node browser.mjs
```

127.0.0.1 임의 포트 시험 서버는 합성 권한과 허용 본문, 4,096바이트 한도를 검사한다. 실제 인증·파일 판별을 대체할 수 없다. Suspense 시험에서는 늦은 응답을 재현하려고 일부러 fetch에 중단 신호를 넘기지 않는다. 320px와 1100px에서 키보드·포인터, 접근성 트리, 파일 선택·Drop, 5·68·4,096바이트 전송의 해시와 최대 동시 요청 2개, 응답 역전, 실패·취소 후 재시도와 자원 회수를 확인한다. Activity에서 숨긴 채 제거하는 시험은 호스트가 신호와 진행·추가 함수를 보관해도 미종료 시점과 늦은 종료 후에 진행·대기 파일이 회수되는지 확인한다. 다른 브라우저·실제 모바일·보조기기와 대규모 부하는 검증하지 않았다.
