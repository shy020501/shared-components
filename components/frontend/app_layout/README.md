# Application Layout · 0.2.0

React Web에서 헤더와 본문을 유지하면서 화면 폭에 따라 탐색과 보조 콘텐츠를 접는다. [AppLayout](src/AppLayout.tsx)은 일반 링크로도, 호스트 라우터의 콜백으로도 쓸 수 있다. 현재 페이지와 실제 화면 전환은 호스트가 결정한다.

## 설치와 실행

빌드에는 Node.js 24 이상, TSX와 CSS import를 처리하는 번들러가 필요하다. 호스트가 `react`와 `react-dom`을 각각 `^19.0.0` 범위의 같은 버전으로 한 번 제공한다. 훅과 DOM 렌더러가 같은 React를 사용하도록 두 패키지를 peer로 선언했다. 다른 런타임 패키지나 필수 Component는 없다. [개발 의존성](package.json)은 검증용이다.

다음은 이 디렉터리에서 시작하는 새 호스트 예시다. Node.js 24, npm 11과 POSIX 셸 기준이며 두 방식 중 하나만 고른다. 기존 앱에서는 호스트의 잠금 파일과 도구 설정을 유지한다.

```sh
consumer=$(mktemp -d)
cp examples/basic.tsx "$consumer/"
```

**소스 복사 기본 방식**은 로컬 CSS와 타입 선언을 포함한 `src` 전체를 복사한다. 호스트의 TypeScript와 번들러가 같은 공개 이름을 찾게 한다. 아래 esbuild는 tsconfig의 paths를 읽는다.

```sh
cp -R src "$consumer/layout"
echo '{"compilerOptions":{"paths":{"@shared-components/app-layout":["./layout/index.ts"]}}}' > "$consumer/tsconfig.json"
```

**npm 패키지 방식**은 다음 명령으로 준비한다. [배포 이력](RELEASES.md)에 기록한 커밋과 체크섬을 확인한다. 배포 목록은 package.json, README.md와 src 전체다. 설치한 패키지의 TypeScript와 CSS도 변환 대상에 넣는다.

```sh
npm pack --dry-run --json --offline --ignore-scripts
npm pack --ignore-scripts --pack-destination "$consumer"
tar -tzf "$consumer/shared-components-app-layout-0.2.0.tgz"
sha256sum "$consumer/shared-components-app-layout-0.2.0.tgz"
echo '{}' > "$consumer/tsconfig.json"
```

**공통 실행**은 아래와 같다. [실행 예제](examples/basic.tsx)의 `verify()`가 #root에 일정을 렌더하고 두 번째 링크를 선택한다. 출력된 로컬 주소를 브라우저로 열면 제목은 `Passed`, 본문은 ‘이번 주 할 일’이다. 좁은 화면에서는 ‘메뉴 열기’를 누르면 링크가 보인다. ‘오늘’을 선택하면 URL이 유지되며 본문과 현재 페이지 표시가 바뀐다. 주소 끝에 `?planner`를 붙이면 팀 일정 화면을 볼 수 있다. 검사는 두 화면 모두에서 실행한다. 확인 후 Ctrl+C로 종료한다.

```sh
(
  set -e
  cd "$consumer"
  echo '{"name":"layout-host","private":true,"type":"module"}' > package.json
  npm install --ignore-scripts --save-exact react@19.3.1 react-dom@19.3.1
  npm install --ignore-scripts -D --save-exact @types/react@19.3.3 @types/react-dom@19.3.0 typescript@6.0.3 esbuild@0.28.2
  if test -f shared-components-app-layout-0.2.0.tgz; then
    npm install --ignore-scripts --strict-peer-deps ./shared-components-app-layout-0.2.0.tgz
  fi
  npm ci --ignore-scripts --strict-peer-deps
  npm ls react react-dom --all
  echo 'import {verify} from "./basic"; verify().then(() => document.title = "Passed")' > main.ts
  echo '{"extends":"./tsconfig.json","compilerOptions":{"jsx":"react-jsx","module":"ESNext","moduleResolution":"bundler","target":"ES2022","strict":true,"noEmit":true}}' > check.json
  ./node_modules/.bin/tsc -p check.json
  mkdir dist
  echo '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="main.css"><div id="root"></div><script src="main.js"></script>' > dist/index.html
  ./node_modules/.bin/esbuild main.ts --bundle --jsx=automatic --outdir=dist --servedir=dist --serve=127.0.0.1:0
)
```

## 공개 인터페이스

```tsx
import { AppLayout, type AppLayoutProps } from "@shared-components/app-layout";

const props: AppLayoutProps = {
  header: "도움말",
  sidebar: "문서 목록",
  navigation: [{ id: "guide", label: "안내", href: "#guide" }],
  activeId: "guide",
  className: "docs",
};
const page = <AppLayout {...props}><h1 id="guide">시작하기</h1></AppLayout>;
```

`AppLayout(props: AppLayoutProps)`는 JSX 요소를 반환한다. 모든 속성을 생략할 수 있다.

| 속성 | 타입 | 생략 시 동작과 계약 |
| --- | --- | --- |
| header, sidebar | ReactNode | 생략, null 또는 boolean이면 해당 슬롯을 비운다. sidebar는 탐색 다음에 온다. |
| children | ReactNode | 항상 렌더하는 main의 내용이며 기본은 비어 있다. |
| navigation | readonly { id: string; label: string; href: string }[] | 기본은 빈 목록이다. 링크가 없으면 nav를 생략하며 sidebar도 비면 패널과 토글을 생략한다. |
| renderNavigationItem | (item, current: boolean) => ReactNode | 생략하면 label을 텍스트로 출력한다. 지정하면 각 링크의 내용만 교체한다. |
| panelPlacement | `"side"` 또는 `"top"` | 넓은 화면에서 기본 side는 본문 옆에 세로 탐색을 둔다. top은 헤더와 본문 사이에 가로로 줄바꿈하는 탐색과 그 아래 sidebar를 둔다. |
| breakpointPx | number | 기본 미디어 쿼리는 48rem 이상이다. 지정하면 해당 CSS 픽셀 이상을 넓은 화면으로 본다. |
| activeId | string | 일치하는 ID에만 `aria-current="page"`를 표시한다. 생략하거나 일치하지 않으면 표시하지 않는다. |
| onNavigate | (id: string, href: string) => void | 생략하면 브라우저가 이동한다. 지정하면 일반 클릭과 Enter의 기본 이동을 막고 원래 ID와 href를 한 번 전달한다. |
| className | string | 루트의 `sc-app-layout`에 추가한다. 기본은 추가 클래스 없음이다. |

- `breakpointPx`는 1부터 `Number.MAX_SAFE_INTEGER`까지의 정수다. 문자열·소수·범위 밖 값은 `RangeError`, 잘못된 배치나 함수가 아닌 렌더러는 `TypeError`다. 패널이 없어도 렌더 시 검사한다.
- 수정 키 조합이나 보조 버튼, 이미 취소된 이벤트에는 개입하지 않는다. 활성 ID는 콜백 후에도 호스트가 갱신해야 한다. 콜백 반환값을 기다리거나 오류를 복구하지 않는다. 라우팅 실패 처리와 전환 후 본문 포커스는 호스트가 맡는다.
- ID는 목록에서 고유해야 하며 세 필드 모두 공백만 있거나 비어 있으면 안 된다. href는 문서의 base URI 기준으로 HTTP(S) URL로 해석되어야 한다. 위반하면 렌더 중 `TypeError`가 발생한다. 외부 출처도 허용하므로 입력의 신뢰 여부, 이동 대상 허용 목록과 권한은 호스트에서 검사한다.

### 키보드와 스크린 리더

- 두 배치 모두 전환 폭 미만에서 세로 탐색을 사용한다. 이때 패널은 처음에 접히고 ‘메뉴 열기’가 보인다. Enter나 Space로 펼치면 ‘메뉴 닫기’와 확장 상태가 표시된다. Tab으로 링크에 진입한다. 토글 또는 패널 안에서 Escape를 누르면 메뉴가 닫히고 토글로 포커스가 돌아간다. 하위 컨트롤이 취소한 Escape는 무시한다.
- 좁은 화면에서 일반 링크를 선택하면 메뉴가 닫힌다. `onNavigate`를 지정하면 콜백 호출 전에 토글로 포커스를 돌린다. 이후 호스트가 새 본문으로 포커스를 옮길 수 있다. 콜백을 생략하면 브라우저의 기본 탐색이 최종 포커스를 결정한다. 예를 들어 `href="#guide"`로 이동할 때 `<h2 id="guide" tabIndex={-1}>`가 포커스를 받을 수 있다.
- 화면이 좁아질 때 패널 안에 있던 포커스는 토글로, 넓어질 때 토글에 있던 포커스는 패널로 옮긴다. 헤더와 본문의 포커스는 유지한다.
- 접어도 슬롯은 마운트 상태다. 화면 폭이나 `breakpointPx` 변경으로 넓은 화면과 좁은 화면이 전환되거나 패널이 제거되면 펼침 상태를 초기화한다. 좁은 상태에서 전환 폭만 바꾸면 열린 메뉴와 초점을 유지한다. 패널이 사라지면 미디어 쿼리 리스너도 해제한다. 전역 스타일, 라우터, 브라우저 저장소를 변경하지 않는다.

### 팀 일정 화면 구성

[실행 예제](examples/basic.tsx)의 팀 일정 화면은 헤더에 팀 이름을 넣고, 탐색 뒤의 보조 링크와 본문 목록을 호스트가 구성한다. 폭이 900px 이상이면 본문 위에 패널이 온다. 다음과 같이 슬롯 안의 요소에 직접 스타일을 주고 루트에 호스트 클래스를 지정한다.

```tsx
<AppLayout
  className="team"
  header={<h1>팀 일정 <small>기획실</small></h1>}
  navigation={[{ id: "today", label: "오늘", href: "#today" }]}
  activeId="today"
  panelPlacement="top"
  breakpointPx={900}
  renderNavigationItem={({ label }, current) => (
    <strong><span aria-hidden="true">{current ? "● " : "○ "}</span>{label}</strong>
  )}
  sidebar={<a href="#tasks">할 일로 이동</a>}
>
  <section id="today" style={{ maxWidth: "60rem", marginInline: "auto" }}>
    <h2 id="tasks">오늘 할 일</h2>
    <ul><li>회의 준비</li></ul>
  </section>
</AppLayout>
```

`renderNavigationItem`은 읽기 전용 `{ id, label, href }`와 `activeId === id`를 받는다. 렌더 중 호출하므로 부수 효과 없이 비대화형 내용만 반환한다. AppLayout이 실제 링크, href, 현재 위치, 키보드 조작과 메뉴 닫기를 유지한다. 렌더러를 쓰면 원래 label을 링크의 접근 가능한 이름으로 설정한다. 보이는 이름도 label과 일치시키고 장식은 보조 기술에서 숨긴다. 버튼·링크·탭 정지점은 링크 안에 중첩하지 않는다. 별도 조작은 슬롯에 두고 이름·상태 안내·키보드 동작과 초점을 호스트가 관리한다.

## 테마와 제약

[지역 CSS](src/app-layout.css)의 변수를 조상이나 className으로 지정한 루트에서 재정의한다. 루트에 직접 지정한 값이 상속보다 우선한다. 기본 글자색은 상속, 배경은 투명이다. 아래 예시는 기본값을 모두 보여준다.

```css
.docs {
  --sc-app-layout-color: inherit;
  --sc-app-layout-background: transparent;
  --sc-app-layout-gap: 1rem;
  --sc-app-layout-sidebar-width: 16rem;
  --sc-app-layout-active-color: #16459a;
  --sc-app-layout-active-background: #edf4ff;
  --sc-app-layout-toggle-padding: 0.5rem 0.875rem;
  --sc-app-layout-link-padding: 0.625rem 0.875rem;
  --sc-app-layout-nav-gap: 0;
}
```

`gap` 변수는 헤더·패널·토글·본문 사이에, `nav-gap`은 넓은 top 배치의 링크 사이에 적용한다. `toggle-padding`과 `link-padding`은 각각 토글과 링크의 CSS padding이다. 각 속성에 유효한 CSS 값을 사용한다. 예를 들어 `.team { --sc-app-layout-gap: 1.5rem; --sc-app-layout-nav-gap: 0.5rem; }`으로 간격을 바꾼다. `sidebar-width`는 넓은 side 배치에서만 사용하며 레이아웃의 40% 이하로 제한한다.

긴 단어는 줄바꿈하고 넓은 표나 pre는 슬롯 안에서 가로 스크롤한다. 넘침 영역 밖에 뜨는 팝업은 호스트의 포털을 사용한다. 버튼과 탐색 이름은 한국어다. 한 페이지에 하나의 main을 유지하고 테마의 대비를 확인한다. 접힘은 뷰포트 기준이며 모달이나 포커스 트랩은 제공하지 않는다.

HTTP(S) 문서에서 DOM, URL.parse, matchMedia, CSS Grid와 :has()를 지원하는 브라우저가 필요하다. 모바일은 호스트가 viewport 메타 태그를 설정한다. SSR과 React Native는 지원하지 않는다.

## 컨테이너와 검증

호스트 빌드 단계에서 잠금 설치와 타입 검사 후 JS와 CSS를 번들링한다. 최종 이미지에는 HTML과 정적 결과물만 복사한다. non-root 정적 서버에 읽기 권한만 주면 된다. 전용 OS·CPU, 드라이버, 추가 서비스, 환경변수, 볼륨과 영속 데이터가 없다. 서버 비밀을 슬롯, URL 또는 번들에 넣지 않는다. 새로고침하면 로컬 메뉴 상태가 사라진다.

저장소 루트에서 Python 검증 환경, Linux bubblewrap, Node.js 24, npm 11과 Chromium을 준비하고 다음을 실행한다.

```sh
python scripts/validate_registry.py --component app_layout
python scripts/verify_components.py --component app_layout
python scripts/verify_portability.py --component app_layout
```

[사용자 이벤트 테스트](tests/app-layout.test.tsx)는 슬롯, 활성 상태, 기본 이동, 오류와 정리를 검사한다. 이식성 검증은 원본과 네트워크를 차단한 환경에서 각 반입 방식의 타입 검사, 번들, Chromium 예제를 실행한다.

[실제 화면 시험](tests/browser.mjs)은 위에서 만든 새 소비자에서 다음과 같이 재현한다. Component 디렉터리에서 시작하고 CHROMIUM_PATH에 설치된 브라우저 실행 파일을 지정한다. 기본 1280·768·767·320px와 맞춤 1280·901·900·899·768·767·320px에서 긴 본문, 빈 목록, 접근성 트리, 키보드, 테마, 폭 전환 시 포커스와 기본 링크의 문서 내 이동, 맞춤 링크 선택 후 본문 초점 검사를 모두 통과해야 한다.

```sh
cp -R tests "$consumer/"
(
  cd "$consumer" || exit 1
  npm install --ignore-scripts -D --save-exact playwright-core@1.66.0
  echo '{"extends":"./check.json","compilerOptions":{"noUncheckedSideEffectImports":true},"include":["tests/host-css.ts","tests/viewport.tsx"]}' > host-css.json
  ./node_modules/.bin/tsc -p host-css.json
  CHROMIUM_PATH="${CHROMIUM_PATH:-$(command -v google-chrome)}" node tests/browser.mjs
)
```

CSS 타입 선언은 `src/app-layout.css.d.ts` 한 파일에 대응한다. 위 [타입 회귀 시험](tests/host-css.ts)은 호스트에서 존재하지 않는 CSS를 가져올 때 TypeScript 오류가 유지되는지 확인한다. 누락 오류를 가리는 전역 CSS 선언이 없는 새 소비자에서 실행한다.

Ubuntu 22.04 x86-64에서 Node.js 24.23.0, npm 11.21.3, React와 React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, Chromium 158.0.8127.107로 확인했다. 이 버전에서 Docker 소비자, 다른 브라우저, 실제 보조 기술 및 지원 범위의 모든 조합은 시험하지 않았다.

업데이트할 때 [명세](component.yaml)와 [배포 이력](RELEASES.md)을 대조하고 호스트의 잠금, tarball 또는 원본 소스와 로컬 패치를 함께 보존한다.
