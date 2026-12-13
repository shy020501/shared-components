# URL State · 0.1.0

공유한 링크에서 필터나 페이지를 복원하는 React Web Hook이다. 쿼리가 상태의 원본이다. 같은 화면에서 여러 위젯이 각자 맡은 키를 바꿀 수 있다.

```tsx
import { numberCodec, useUrlState } from "@shared-components/url-state";

function Count() {
  const [page, set] = useUrlState("page", numberCodec, 1);
  return <button onClick={() => set(page + 1, "push")}>{page}</button>;
}
```

`?page=2&lang=ko#list`에서 버튼은 2를 표시한다. 누르면 3이 되고 뒤로 가면 2로 돌아간다. 언어와 해시는 그대로 유지된다. 키가 없거나 `?page=2&page=3`이면 1을 표시한다. [기본 예제](examples/basic.tsx)는 두 페이지의 여행 카드를 그리고 쓰기 실패도 안내한다.

**공개 가능한 값만 넣는다.** 주소는 복사되거나 이력, 서버 로그와 참조 정보에 남을 수 있다. 인증정보, 토큰, 개인정보와 본문은 저장하지 않는다. 키 이름이나 값의 민감도를 자동 판별하지 않는다. 서버는 권한과 값을 다시 검사해야 한다.

## 반입

Node.js 24 이상, npm 11, ES2022·React 자동 JSX·TypeScript 원본을 처리하는 번들러가 필요하다. 호스트에 React와 React DOM 각각 `^19.0.0`을 같은 버전 한 쌍으로 설치한다. 새 호스트의 예는 `npm install --save-exact react@19.3.1 react-dom@19.3.1`이다. 브라우저에서 URL, URLSearchParams와 History API를 사용한다. React Native와 Expo는 지원하지 않는다. 별도 서비스, 환경변수, OS·CPU 제약이나 파일 쓰기 권한은 없다.

아래 POSIX 셸 명령은 Component 루트에서 실행한다. `HOST`는 별도로 준비한 호스트 루트의 절대 경로다. 두 방식 중 하나만 사용하고 호스트 잠금과 로컬 패치를 보존한다. [명세](component.yaml), 예제, 시험, [배포 이력](RELEASES.md)은 원본 저장소의 같은 버전 디렉터리에서 확인한다.

**기본 소스 복사**는 `src` 전체가 대상이다.

```sh
mkdir "$HOST/url_state" && cp -R src/. "$HOST/url_state/"
```

호스트 tsconfig.json의 `compilerOptions.paths`에 `"@shared-components/url-state": ["./url_state/index.ts"]`를 추가한다. 번들러에서도 같은 별칭을 사용한다. 별도 CSS와 자산은 없다.

**npm 패키지**는 공개 이름에서 동일한 ESM `./src/index.ts`로 진입한다. 패키지 내부 TSX를 변환하도록 설정한다. 빈 경로에 보관한 tarball의 파일과 SHA-256을 이력과 대조하고 설치한다.

```sh
mkdir "$HOST/url-vendor" || exit 1
npm pack --offline --ignore-scripts --pack-destination "$HOST/url-vendor"
tar -tzf "$HOST/url-vendor/"*.tgz
sha256sum "$HOST/url-vendor/"*.tgz
(cd "$HOST" && npm install --ignore-scripts --strict-peer-deps ./url-vendor/*.tgz && npm ls react react-dom --all)
```

## 읽기와 쓰기

`useUrlState<T>(key, codec, fallback)`은 `[value, set]`을 반환한다. 키는 대소문자를 구분하는 비어 있지 않은 문자열이다. 공백뿐인 키, 잘못된 유니코드 키, 메서드가 없는 코덱·어댑터, 기본값 검증 실패는 설정 오류다. 사용자 코덱을 포함해 명시한 `validate(fallback)`이 true를 반환하지 않거나 예외를 던지면 SSR과 브라우저 모두 구독 전에 입력을 담지 않는 TypeError를 던진다. 같은 키를 보는 위젯은 같은 의미의 코덱과 기본값을 사용한다.

| 공개 코덱 | 허용 값과 복원 규칙 |
| --- | --- |
| `stringCodec` | 빈 문자열 포함 단일 문자열. `?q`와 `?q=` 모두 빈 문자열이다. |
| `numberCodec` | 공백 없는 유한 십진수. 부호, 소수점, 지수를 허용한다. 예를 들어 `-1.5`, `.2`, `1e3`은 유효하다. 빈 값, 16진수, NaN과 무한대는 거부한다. JS number 정밀도를 사용하며 -0은 0으로 쓴다. |
| `booleanCodec` | 소문자 `true`, `false`만 읽는다. |
| `stringArrayCodec` | `?tag=a&tag=&tag=a`는 `["a", "", "a"]`다. 기본값은 `[]`이며 빈 배열을 쓰면 키가 사라진다. |

- 누락, 스칼라 반복, 읽기·파싱 예외와 검증 실패는 기본값으로 표시한다. 읽기만으로 주소를 고치지 않는다. 내장 코덱의 parse와 serialize를 직접 호출하면 잘못된 입력에 TypeError가 날 수 있다.
- `set(value, mode?)`는 기본적으로 현재 항목을 교체한다(`"replace"`). 사용자가 뒤로 갈 지점을 추가하려면 `"push"`를 지정한다. 매번 최신 주소를 복제해 해당 키만 변경한다. 같은 키는 마지막 쓰기가 우선한다. 여러 쓰기는 각각 반영되며 일괄 롤백은 없다.
- 기본값을 쓰면 잘못된 값이나 명시된 기본값도 제거한다. 이외에는 직렬화 결과가 같으면 이력을 늘리지 않는다. 예를 들어 `?page=2.0`에 숫자 2를 다시 쓰면 원래 표기를 유지한다. 성공과 무변경은 true다. 잘못된 값·모드, 검증·직렬화·이력 실패, 서버와 해제된 Hook의 쓰기는 false다. 자동 재시도하지 않는다.
- 같은 키와 저장소에서 보관한 `set`은 가장 최근에 화면에 반영된 코덱과 기본값을 사용한다. 인라인 코덱을 매번 새로 만들거나 무관한 상태로 다시 렌더해도 이전 함수로 쓸 수 있다. 검증 범위를 좁힌 뒤에는 지연된 호출에도 새 범위를 적용한다. 키·어댑터 교체나 해제 뒤에는 이전 함수가 false를 반환한다.
- 값은 URLSearchParams가 디코딩한다. 공백은 `+`, 더하기 기호 자체는 `%2B`로 쓸 수 있다. 다른 키의 값과 반복 순서, 경로, 해시와 브라우저 history.state를 유지한다. 쓰면 담당 키가 끝으로 이동하거나 다른 키의 이스케이프 표기가 정규화될 수 있다. 서명된 원문을 보존해야 하는 주소에는 사용하지 않는다.
- DOM 없이 import할 수 있다. 서버 렌더와 hydration 첫 화면은 기본값이고 마운트 후 실제 쿼리로 맞춘다. 서버에서 요청 URL을 추론하거나 외부 구독을 시작하지 않는다.

## 맞춤 코덱과 라우터

```tsx
import { type Codec, numberCodec, UrlStateProvider, type UrlStateAdapter,
  useUrlState } from "@shared-components/url-state";

const pageCodec: Codec<number> = {
  parse: values => numberCodec.parse(values),
  serialize: page => numberCodec.serialize(page),
  validate: page => Number.isInteger(page) && page >= 1 && page <= 10,
};

function Page() {
  const [page, set] = useUrlState("page", pageCodec, 1);
  return <button onClick={() => set(page === 10 ? 1 : page + 1, "push")}>{page}</button>;
}

function Pages({ router }: { router?: UrlStateAdapter }) {
  return <UrlStateProvider adapter={router}><Page /><Page /></UrlStateProvider>;
}
```

`Codec<T>`의 순수 동기 함수 `parse(values: readonly string[]): T`는 해당 키의 모든 값을 받는다. 잘못된 입력은 예외로 알린다. 선택한 `validate(value: T): boolean`은 읽기와 쓰기 모두 true만 허용한다. 예외도 실패다. 검증기가 없는 사용자 타입의 업무 유효성은 호스트가 보장한다. 직렬화는 쓸 때만 실행한다. `serialize(value: T): string[]`은 결정적이어야 하고 서로 다른 값에 같은 표현을 쓰지 않는다. 객체는 직렬화한 문자열 열로 기본값과 비교한다. 기본값 외의 값은 한 개 이상의 문자열로 표현하고 다시 파싱·검증·직렬화할 수 있어야 한다. 단독 서로게이트는 쓰지 않는다. 예시의 11은 거부되고 10에서 버튼을 누르면 키가 지워진다.

기본 Hook에는 Provider나 특정 Router가 필요 없다. `UrlStateProviderProps`의 `children`은 ReactNode이고 `adapter`는 선택이다. Provider는 DOM을 추가하지 않는다. 기본 어댑터는 같은 모듈의 Hook들이 공유한다. 라우터를 쓸 때는 같은 Provider 아래에 위젯을 두고 다음 계약의 안정적인 객체를 전달한다.

| UrlStateAdapter 메서드 | 호스트 책임 |
| --- | --- |
| `read(): URL` | 매번 현재 절대 URL을 동기 반환한다. Hook은 빌린 URL을 변경하지 않는다. |
| `write(url: URL, mode: "push" \| "replace"): void` | 경로와 라우터의 기존 이력 상태를 보존해 동기 반영한다. 실패 시 변경 전에 예외를 던진다. 비동기 전환이나 무시된 쓰기를 Hook이 감지하거나 취소할 수 없다. |
| `subscribe(notify: () => void): () => void` | 외부 이동 후 notify를 호출하고 해제 함수를 반환한다. 설치 중 실패하면 직접 회수한다. 설치 실패는 TypeError다. |

자체 쓰기와 브라우저 popstate는 구독자에게 전달된다. 외부에서 pushState·replaceState를 직접 호출해도 자동 통지되지 않는다. 라우터가 subscribe로 알려야 한다. Hook은 히스토리 메서드를 덮어쓰지 않는다. 마지막 Hook 해제와 어댑터 교체 시 이전 구독을 끊고 늦은 알림을 무시한다. 내부 구독을 무효화한 뒤 해제 함수를 한 번 호출한다. 해제 함수의 동기 예외는 React나 콘솔에 전달하지 않고 새 화면과 구독을 유지한다. 어댑터가 자체 자원을 회수하고 필요한 진단에서 민감한 내용을 제거해야 한다. 호스트의 해제 실패로 남은 외부 자원은 Hook이 회수할 수 없다. 라우터 자체와 브라우저 이력은 남는다.

## 화면과 비용

[확장 예제](examples/extended.tsx)는 바닷가 필터를 push, 찜 필터를 replace로 적용한다. 두 버튼을 누르면 강릉 카드만 남고 한 번 뒤로 가면 전체 목록으로 돌아간다. 두 예제 모두 화면은 호스트가 그린다. 공개 스타일, className, 렌더 슬롯이나 별도 조작 요소가 없다. 호스트가 실제 버튼의 이름·누름 상태, Tab 순서와 Enter·Space, 가시적 초점, 결과·오류 안내와 화면 이동 후 초점을 관리한다. 예제의 버튼은 필터 변경 중 그대로 유지된다.

브라우저 표준과 React의 useSyncExternalStore로 라우터 없이 동기 스냅샷과 SSR을 공유한다. React·React DOM은 같은 프로젝트에서 관리하는 MIT 패키지다. 추가 런타임 의존성은 없다. 배포 전 호스트 잠금의 보안 공지, 라이선스와 전이 패키지를 재검토한다. 특정 버전의 보안 지원 기간을 보장하지 않는다.

활성 Hook마다 콜백 하나를 보관하고 저장소마다 외부 구독 하나를 유지한다. 쿼리가 바뀌면 구독자마다 쿼리를 다시 파싱하므로 기본 처리 비용은 구독자 수와 주소 길이에 비례한다. 변환 함수 비용은 별도다. 입력 중간 상태는 호스트가 보관하고 확정 시 쓰는 등 길이와 호출 빈도를 제한한다. 브라우저별 URL·이력 한도와 쓰기 실패 안내는 호스트가 관리한다.

## 검증

[명세의 세 명령](component.yaml)은 저장소의 Linux 격리 도구에서 실행한다. 추가 [Chrome 시험](tests/browser.mjs)은 위 두 방식으로 각각 준비한 새 호스트에서 실행한다. 소스 방식은 앞서 설명한 별칭을 가진 tsconfig.json을 두고 npm 방식은 빈 설정 `{}`을 사용한다. 다음 명령은 원본 Component 디렉터리에서 시작한다.

```sh
cp -R examples "$HOST/"
cp tests/browser.mjs "$HOST/"
(
  set -e
  cd "$HOST"
  npm install --ignore-scripts --strict-peer-deps -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2 playwright-core@1.66.0
  echo '{"extends":"./tsconfig.json","compilerOptions":{"strict":true,"noEmit":true,"module":"ESNext","moduleResolution":"Bundler","target":"ES2022","jsx":"react-jsx","types":["react","react-dom"]},"include":["examples/*.tsx"]}' > check.json
  ./node_modules/.bin/tsc -p check.json
  CHROMIUM_PATH="$(command -v google-chrome)" node browser.mjs
)
```

Chrome 경로를 환경에 맞춰 지정한다. 320px와 1280px에서 예제 두 개, 카드의 키보드·포인터 조작, 초점과 접근성 트리, 동시 쓰기, 복사·새로고침·뒤로·앞으로, 세 번의 재마운트와 어댑터 교체 후 구독 수를 확인한다. 사용자 기본값 거부, 지연된 쓰기, 정상 해제와 해제 예외가 발생한 경우의 화면 유지도 검사한다. 실제 보조기기와 모바일 단말은 별도 검증 대상이다.
