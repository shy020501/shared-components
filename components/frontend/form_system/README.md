# Form System

React Web에서 입력 검증과 비동기 제출을 함께 관리하는 폼이다. 호스트는 입력, 레이블, 검증 규칙, 제출할 작업을 정한다. 필드 경로별 타입과 검증, 제어형 입력 연결은 React Hook Form에 맡긴다. 여러 단계의 데이터 보존, 서버 검증, 요청 취소가 필요하면 호스트에서 구현한다.

## 설치

Node.js 24 이상과 TSX, ESM, CSS를 처리하는 브라우저 번들러가 필요하다. 호스트가 `react`와 `react-dom`을 같은 19 버전 한 쌍으로 제공한다(각 `^19.0.0`). 런타임 의존성은 `react-hook-form@^7.93.0`이다. 다른 Shared Component는 필요 없다.

- **소스 복사(기본)**. [src](src) 전체를 호스트의 `src/form_system/`에 복사한다. 호스트 루트에서 `npm install 'react-hook-form@^7.93.0'`을 실행한다. TypeScript의 `compilerOptions.paths`에 `"@shared-components/form-system": ["./src/form_system/index.ts"]`를 추가하고 번들러에도 동일한 매핑을 적용한다. 상대 경로와 CSS 선언을 보존한다.
- **npm 패키지**. Component 루트에서 `npm pack --ignore-scripts`를 실행한다. 파일 목록과 SHA-256을 확인하고 호스트 루트에 옮겨 `npm install --ignore-scripts --strict-peer-deps ./shared-components-form-system-0.1.0.tgz`로 설치한다. 이 패키지의 TSX와 CSS도 번들링 대상에 포함한다. 호스트가 직접 Controller를 사용하면 같은 React Hook Form을 직접 의존성으로 선언한다.

## 사용 예

```tsx
import { Form } from "@shared-components/form-system";

type Contact = { name: string };

export function ContactForm({ save }: { save: (data: Contact) => Promise<void> }) {
  return (
    <Form<Contact> defaultValues={{ name: "" }} onSubmit={save} className="contact">
      {({ register, isSubmitting, reset }) => (
        <>
          <label>이름<input {...register("name", { required: "이름을 입력하세요." })} /></label>
          <button type="submit">{isSubmitting ? "저장 중" : "저장"}</button>
          <button type="button" onClick={reset}>초기화</button>
        </>
      )}
    </Form>
  );
}
```

### 예약 예제 가져오기

npm 패키지에는 `README.md`, `package.json`과 `src/`만 들어 있다. 소스 복사와 npm 설치 모두 [0.1.0 예약 예제 원본](https://github.com/shy020501/shared-components/blob/039509fc4ddad2eab5ff3fa40f5a983bd98f2864/components/frontend/form_system/examples/basic.tsx)에서 **파일 전체**를 호스트의 `src/basic.tsx`로 저장한다. 원본은 `shy020501/shared-components`의 커밋 `039509fc4ddad2eab5ff3fa40f5a983bd98f2864`, 경로 `components/frontend/form_system/examples/basic.tsx`다. 두 화면이 공유하는 `TimePicker`와 타입도 이 파일에 있다.

예제에서 `Controller`를 직접 가져오므로 호스트에 `react-hook-form@^7.93.0`을 직접 의존성으로 선언한다. `src/` 안의 다른 TSX 파일에서 `import { BookingForm, DeskForm } from "./basic";`으로 가져와 원하는 화면의 `onSubmit`에 저장 함수를 전달한다. 기본 화면은 `{ name, slot }`, 맞춤 화면은 `{ profile: { name }, slot }`을 전달한다.

두 화면의 동작을 자동으로 확인하려면 빈 `#root`가 있는 별도 페이지에서 같은 파일의 `verify`를 가져와 `await verify()`를 실행한다. 기본 화면과 맞춤 화면에서 차례로 빈 폼 제출, 지연된 첫 요청의 실패, 같은 값으로 재시도, 초기화를 확인한다. 성공하면 다시 입력할 수 있는 폼이 남고 실패하면 예외를 던진다. 예제의 제출은 메모리에서만 실행한다.

## 공개 계약

[진입점](src/index.ts)에서 값 `Form`과 타입 `FormProps`, `FormFields`를 named import한다. [타입 정의](src/Form.tsx)에서 `T extends FieldValues`는 호스트의 폼 데이터다.

| 이름 | 동작 |
| --- | --- |
| `Form<T>(props: FormProps<T>)` | 브라우저 기본 검증과 페이지 이동을 막는 form 요소를 반환한다. `className?: string`은 기본 `sc-form`에 추가된다. |
| `defaultValues: T` | 필수다. 마운트 시 모든 필드의 초기값을 제공한다. 객체를 변경하지 않는다. 다른 레코드를 열려면 React의 key를 변경한다. |
| `onSubmit: (values: T) => void \| Promise<void>` | 필수다. 검증에 성공한 값을 한 번 전달한다. 서버가 실패하면 호스트가 throw 또는 reject해야 한다. |
| `children: (fields: FormFields<T>) => ReactNode` | 필수다. 아래 속성으로 입력과 버튼을 렌더한다. 내부에 다른 form을 넣지 않는다. |

### FormFields 속성

- `register(name, options?)`의 결과를 입력에 펼친다. React Hook Form의 `FieldPath<T>`, `RegisterOptions`와 반환 속성에 오류 설명 속성을 더한다. 규칙 기본값은 없다. 예를 들어 숫자는 숫자 초기값과 `valueAsNumber: true`를 함께 사용한다. 기본 텍스트 값은 문자열이며 공백 제거는 자동으로 하지 않는다.
- 경로는 비어 있지 않은 이름을 점으로 연결한다. 예를 들어 `profile.name`, `rows.0.name`을 사용할 수 있다. React Hook Form이 다른 경로로 해석하는 따옴표(`'`, `"`), 대괄호(`[`, `]`)와 빈 조각은 허용하지 않는다. 어느 위치든 `_f`, `__proto__`, `constructor`, `prototype`은 내부 예약 키다. `register`와 `describe`는 이런 표기와 예약 키에 TypeError를 던진다.
- `Controller`만 사용해도 초기값, 현재 값, 제출 데이터의 키와 폼 내부 컨트롤의 name 속성에 같은 경로 규칙을 적용한다. 위반 시 제출을 차단하고 `submitError`로 알린다. name 속성이 없는 버튼과 보조 요소는 검사에서 제외한다.
- 최상위 `root`와 그 하위 경로는 React Hook Form의 전역 오류에 예약되어 있다. 초기값이나 현재 값, 제출 데이터에 최상위 `root` 키가 있으면 값과 무관하게 제출을 차단하고 `submitError`로 필드 이름 변경을 안내한다. `profile.root`처럼 다른 키 아래의 root는 사용할 수 있다.
- `control`은 React Hook Form의 `Control<T>`다. 제어형 입력에서는 `Controller`에 넘기고 실제 입력에 `{...field} {...describe(field.name)}`를 전달한다. 같은 필드에 register를 중복 적용하지 않는다. 사용자 정의 입력은 ref, 이름, 입력·포커스 이벤트, ARIA 속성을 실제 포커스 가능한 DOM 요소까지 전달한다.
- `errors: FieldErrors<T>`는 초기에는 비어 있다. 제출할 때마다 검증한다. 다음 제출이나 초기화까지 이전 오류가 보일 수 있다. 중첩 경로는 `profile.name`처럼 점으로 구분한다. `describe(name, helpId?)`는 오류가 없으면 빈 객체 또는 도움말을 가리키는 `aria-describedby`를 반환한다. 오류가 있으면 `aria-invalid`를 설정하고 도움말 뒤에 오류 설명 ID를 붙인다. 검증 실패 시 이번 폼의 오류 설명과 연결된 첫 번째 포커스 가능한 입력으로 DOM 순서에 따라 이동한다. 성공 시 포커스를 옮기지 않는다. 설명은 폼 끝의 경고 영역에 일반 텍스트로 표시한다. 메시지가 없는 규칙의 기본 문구는 “입력값을 확인해 주세요.”다.
- `isSubmitting`은 기본 false다. 검증과 제출 중 내부 fieldset이 비활성화되고 폼에 aria-busy가 설정된다. 같은 폼의 중복 제출과 초기화는 무시한다. DOM 밖에서 작동하는 커스텀 컨트롤은 이 값을 사용해 호스트가 비활성화한다.
- `submitError: string | undefined`는 초기에는 undefined다. 검증 함수나 제출 콜백에서 예외가 발생하면 “제출하지 못했습니다. 다시 시도해 주세요.”를 표시한다. 원래 예외를 기록하거나 화면에 표시하지 않는다. 다음 제출 시작 또는 초기화 시 지운다. 예상 가능한 필드 오류는 검증 함수에서 설명 문자열로 반환한다.
- `reset(): void` 또는 `type="reset"` 버튼으로 최초 값과 빈 오류 상태를 복원한다. 성공하거나 실패해도 자동으로 초기화하지 않는다. 마운트가 끝나면 폼 상태가 사라진다. 검증 중 언마운트하면 제출을 시작하지 않는다. 이미 시작한 요청은 호스트가 관리한다.

### 기존 도움말과 오류 설명을 함께 표시하기

호스트가 정한 고유한 도움말 ID를 `describe`에 넘긴다. 기본 입력은 `register` 결과 다음에, 제어형 입력은 `field` 다음에 펼친다. 이후 `aria-describedby`를 다시 덮어쓰지 않는다. 오류가 사라지거나 초기화되면 도움말만 연결된다.

```tsx
<>
  <p id="contact-help">이름을 성과 함께 입력하세요.</p>
  <input aria-label="이름" {...register("name", { required: true })}
    {...describe("name", "contact-help")} />
</>
```

### 필드와 제출 버튼 배치 바꾸기

[예약 예제](#예약-예제-가져오기)의 두 화면은 모두 `children`에서 JSX를 반환한다. `Form`이 검증·제출 상태를 관리하므로 호스트에 별도 폼이나 잠금 상태를 만들 필요가 없다.

| 항목 | 기본 예제 `BookingForm` | 맞춤 예제 `DeskForm` |
| --- | --- | --- |
| 입력 | 예약자와 시간 선택기를 세로로 배치한다. | `profile.name`과 제어형 시간 선택기를 한 행에 놓고 폭이 좁으면 줄을 바꾼다. |
| 검증 실패 | 폼 끝에서 오류 문구를 읽고 첫 오류를 수정한다. | 같은 안내에 더해 `errors.profile?.name`, `errors.slot`이 있는 항목에만 이동 버튼을 제공한다. |
| 초기화 | 예약 버튼 아래에 `<button type="reset">초기화</button>`을 둔다. Form이 초기화 이벤트를 처리한다. | 렌더 함수에서 받은 `reset`을 `<button type="button" onClick={reset}>초기화</button>`에 연결한다. |
| 제출 | `type="submit"` 버튼에 “예약” 또는 “예약 중”을 표시한다. | 초기화 버튼과 제출 버튼을 한 행 양끝에 둔다. `isSubmitting`이면 “접수 중”, 실패 후 `submitError`가 있으면 “다시 접수”로 표시한다. |

- **입력과 키보드**. 호스트가 레이블과 실제 입력을 연결하고 읽기 순서대로 배치한다. 시간 선택기는 `Controller`의 `field`와 `describe`를 실제 `select`까지 전달한다. Tab으로 이동하고 Enter로 제출할 수 있도록 기본 입력과 `type="submit"`을 사용한다. 오류 이동 버튼은 `type="button"`으로 둔다. 초기화는 위 표의 화면별 조합을 사용한다. 모든 버튼에서 Enter와 Space 조작, 보이는 포커스 표시를 유지한다.
- **포커스**. 검증 직후 첫 오류로 이동하는 일은 Form이 맡는다. 사용자가 “시간 수정”을 누르면 호스트가 직접 부여한 고유 ID로 선택기에 초점을 맞춘다. 입력을 고친 뒤에는 다시 제출해야 검증 결과와 이동 버튼이 갱신된다.
- **스크린 리더**. Form이 폼 끝에 하나의 `role="alert"`로 오류를 출력한다. 입력에는 `describe`의 설명 연결을 유지한다. 호스트는 “수정할 항목” 그룹과 각 버튼의 이름을 제공하고, 같은 문구를 별도 경고나 라이브 영역에 반복하지 않는다. 이 방식은 기본 오류 영역을 유지한다. 해당 영역의 마크업을 교체하는 API는 없다.

## 테마와 운영 조건

```css
.contact {
  --sc-form-gap: 1rem;
  --sc-form-error-color: #ad162b;
}
```

[로컬 CSS](src/form.css)의 `--sc-form-gap`은 폼 안의 직접 배치 항목 사이와 오류 문구 위 간격(기본 `0.75rem`), `--sc-form-error-color`는 오류 영역의 글자색(기본 `currentColor`)이다. 호스트가 추가한 행 내부의 배치와 간격은 그 행에 직접 지정한다. 배경과 대비되는 색상, 레이블과 업무별 문구는 호스트가 정한다. 필드 이름과 검증 규칙은 신뢰할 수 있는 코드에서 정한다. 검증 메시지에는 입력 원문과 민감값을 넣지 않는다. 브라우저 입력은 서버에서 다시 검증한다. 호스트는 서버 중복 처리 방지와 요청 제한 시간도 관리한다.

React Native, Expo와 서버 전용 실행은 지원하지 않는다. 폼 밖의 입력, 동적 필드 배열 편집 및 파일 입력 복구는 검증 범위 밖이다. React Hook Form에서 등록 해제한 필드와 disabled 옵션을 지정한 값은 제출에서 빠질 수 있다. 호스트가 값 타입과 변환 규칙을 일치시켜야 한다.

소비자 이미지 빌드 시 호스트 잠금으로 설치하고 타입 검사와 번들링을 거쳐 HTML, JS, CSS만 정적 배포한다. 런타임에 별도 OS·CPU 제약, 시스템 드라이버, 환경변수, 네트워크 서비스, 관리자 권한, 쓰기 권한이나 볼륨이 필요 없다. 재시작이나 새로고침 시 입력을 복원하지 않는다. 서버 비밀을 번들에 넣지 않는다.

## 검증과 업데이트

Ubuntu 22.04 x86-64, Node.js 24.23.0, npm 11.21.3, React와 React DOM 19.3.1, React Hook Form 7.93.0, TypeScript 6.0.3, Vitest 5.1.2, jsdom 31.2.0과 Chrome 158.0.8127.107에서 시험했다. 개발 의존성은 [package.json](package.json)의 devDependencies와 개별 잠금에 있다. 전체 버전 범위와 다른 브라우저는 시험하지 않았다.

저장소 루트에서 Python 검증 환경, bubblewrap, Node.js 24, npm 11과 Chrome을 준비해 실행한다.

```sh
python scripts/validate_registry.py --component form_system
python scripts/verify_components.py --component form_system
python scripts/verify_portability.py --component form_system
```

[사용자 이벤트 테스트](https://github.com/shy020501/shared-components/blob/039509fc4ddad2eab5ff3fa40f5a983bd98f2864/components/frontend/form_system/tests/form.test.tsx)는 필수값, 수량 경계, 오류와 재제출, 초기화와 언마운트를 확인한다. 두 반입 방식 모두 원본과 격리된 소비자에서 타입 검사와 실제 브라우저 예제를 통과해야 한다.

브라우저에서 키보드로 확인하려면 [예약 예제](#예약-예제-가져오기)의 `BookingForm`과 `DeskForm`을 각각 새로 렌더한다. `onSubmit`은 첫 호출만 지연 후 거부하고 두 번째 호출은 성공시키도록 준비한다.

1. Tab으로 예약자에 진입해 Enter를 누른다. 포커스가 예약자에 보이고 두 오류 문구가 한 번씩 나타난다. 맞춤 화면에서는 Tab으로 “시간 수정”에 이동해 Space를 누르면 선택기에 포커스가 보인다.
2. 예약자만 입력하고 Enter를 누른다. 시간 오류만 남고 선택기에 포커스가 이동한다. 방향키로 시간을 선택하고 Tab으로 제출 버튼에 이동한다.
3. Enter로 제출하고 응답 전에 Enter와 더블클릭을 반복한다. 첫 호출은 한 건이어야 한다. 실패 후 값이 유지되며 Tab으로 제출 버튼에 다시 접근해 같은 값으로 재시도할 수 있다. 성공 후 초기화하면 두 입력이 비워지고 예약자 도움말이 유지된다.

[CSS 타입 선언](src/form.css.d.ts)은 form.css에만 적용된다. 전역 CSS 선언이 없는 새 호스트에서 위 반입 방식 중 하나를 적용한 뒤 [타입 회귀 시험](https://github.com/shy020501/shared-components/blob/039509fc4ddad2eab5ff3fa40f5a983bd98f2864/components/frontend/form_system/tests/host-css.ts)을 호스트의 src/에 복사한다. TypeScript 6.0.3과 React 19 타입이 설치된 호스트 루트에서 다음 명령을 실행한다.

```sh
./node_modules/.bin/tsc --noEmit --noUncheckedSideEffectImports -p tsconfig.json
```

호스트의 tsconfig.json에 시험 파일을 포함한다. 컴포넌트의 CSS를 찾고 누락된 호스트 CSS에만 예상한 오류가 생기면 통과한다. 오류를 가리는 전역 선언이 생기면 사용하지 않은 `@ts-expect-error`로 실패한다.

최초 버전은 0.1.0이다. 저장소의 `components/frontend/form_system/RELEASES.md`에서 기준 커밋, 복원과 롤백 절차를 확인한다. 업데이트 전 기존 tarball 또는 복사본, 사용자 패치와 호스트 잠금을 별도로 보관하고 새 환경에서 검증한다.
