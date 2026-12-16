# Shared Components Playground

Storybook 사이드바에서 **화면 구성 → Application Layout → 기본 · 원고 관리**를 연다.
메뉴에서 발행 단계를 바꾼 뒤 Controls에서 배치와 폭을 조정한다. 좁은 화면에서는 메뉴를 펼치고 Tab, Escape로 초점 복귀를 확인한다.
**맞춤 · 표지 편집**은 헤더와 보조 영역, 첫 원고의 배치, 탐색 링크 내부를 바꾼다. 이 Component에는 공개 Headless Hook이 없다.

- 툴바의 Viewport size에서 모바일 390px, 태블릿 768px, 데스크톱 1280px 또는 원래 크기를 선택한다. 테마는 예제의 라이트·다크 표면을 전환한다.
- Application Layout은 선택한 공개 CSS 변수를 바깥 div의 style로 적용한다. Code에는 원고 본문의 제목과 맞춤 첫 원고의 소개만 담고 표지 삽화와 편집실 전용 스타일은 생략한다. **사용 문서**는 같은 버전의 README를 로컬에서 읽는다. GitHub 원문과 문서 안의 외부 링크를 직접 열 때만 인터넷이 필요하다.
- 한글·이모지 등이 포함된 입력값은 Storybook이 URL에 저장하지 않아 새로고침하거나 URL을 공유하면 유지되지 않는다. **Code**는 현재 설정과 예제 코드가 일치하면 **Copy**를 표시한다. 연속 입력이나 초기화 직후에는 코드가 준비되는 동안 이전 내용을 복사할 수 없다.
- **Reset controls**는 해당 Story의 args를 복구하고 예제를 다시 마운트한다. 화면 폭과 테마는 Storybook의 전역 선택으로 유지된다. 전환 폭은 1 이상의 정수(px)로 입력한다. 숫자 입력란을 비워도 이전 값이 남을 수 있으므로 기본 48rem으로 돌아갈 때는 Reset controls를 누른다.

## 예제마다 다른 점

- **Controls**의 공개 Props·Hook 그룹은 소비자가 전달하는 값이다. 호스트·디자인은 화면 구성과 CSS, 시뮬레이션은 지연·실패 등 로컬 동작을 정한다. 현재 선택에 필요한 항목만 보인다. Date & Time Picker에서 `mode`를 `time`으로 바꾸면 날짜 대신 `earliest`와 `latest`가 나타난다.
- URL State는 **Headless** 하나로 시작한다. `useUrlState`의 지역·인원·태그를 바꿔도 예제 안의 이력만 바뀐다. Form System은 `Form`의 `children`으로 필드와 오류 표시를 배치한다. Feedback의 `useToast`는 Provider 안에서 알림을 요청할 때 쓴다.
- File Preview의 Code는 선택한 파일을 포함하고 자료 선택 메뉴는 생략한다. 복사한 예제의 호스트용 CSS 클래스와 변수는 프로젝트 이름에 맞춰 JSX와 스타일에서 함께 바꾼다. 공개 CSS 변수 이름은 사용 문서의 계약을 따른다.
- Drag & Drop은 끄는 동안 자동으로 스크롤하지 않는다. 화면 밖으로 옮길 때는 이동 버튼에서 Space로 시작하고 방향키로 위치를 고른다. 파일 전송과 검색 재시도는 로컬 모의 동작이다.

## 실행과 CI

Node 24, npm 11, Chromium 계열 브라우저가 필요하다. 저장소 루트에서 실행한다.

```sh
npm --prefix playground ci --ignore-scripts --strict-peer-deps
npm --prefix playground run dev
```

개발 주소는 `http://127.0.0.1:6006/`이다. 브라우저 자동 실행과 텔레메트리는 꺼져 있다. 개발 서버를 검사하려면 별도 명령에서 환경 변수 `PLAYGROUND_URL`을 해당 주소(끝에 / 포함)로 지정하고 `npm --prefix playground test`를 실행한다. 같은 작업 폴더에서 정적 빌드와 개발 서버를 동시에 실행하면 Vite가 검사 중에 화면을 다시 불러올 수 있다. Ctrl+C로 서버를 종료한 뒤 빌드한다.

```sh
npm --prefix playground ci --ignore-scripts --strict-peer-deps
npm --prefix playground ls react react-dom --all
npm --prefix playground run check
```

`check`는 `typecheck`(`.storybook` 설정을 포함한 strict, noEmit), `entries`(Registry의 React 항목과 공개 진입점·React·DOM 경로 대조), `build`(정적 Storybook), `catalog`(CSF와 빌드 인덱스 양방향 대조 및 음성 테스트), `test`(Chromium)를 실행한다.
CI에서는 `PLAYGROUND_URL`을 비워 둔다. `test`가 Vite preview로 `storybook-static/`을 임시 로컬 포트의 `/shared-components/` 아래에 서빙하고 종료한다. 배포할 때는 해당 폴더의 **내용**을 프로젝트 하위 경로에 그대로 놓는다. 이 명령은 발행하지 않는다. 예제 전용 호스트를 공개 Component로 잘못 기재하지 않도록 Storybook의 componentsManifest는 생성하지 않는다.

`playwright-core`는 브라우저를 다운로드하지 않는다. PATH의 chromium, chromium-browser, google-chrome이나 macOS·Windows의 일반 설치 경로를 사용한다. 다른 경로는 `CHROMIUM_PATH`에 실행 파일을 지정한다. `CAPTURE_DIR`을 지정할 때만 PNG를 저장한다.

[tsconfig.json](tsconfig.json)의 공개 이름과 [Vite 설정](.storybook/packages.ts)은 같은 package.json exports와 src/index.ts를 사용한다. 호스트 잠금으로 런타임과 타입을 고정하고 Vite에서 호스트 의존성을 중복 제거한다. 루트나 개별 Component 설치, npm link, 패키지 발행은 필요 없다. 버전은 [package.json](package.json)에 고정한다.

## GitHub Pages 배포

[Deploy Playground](../.github/workflows/deploy-playground.yml)는 `main` push로 `playground/**`, `components/frontend/**`, `registry.yaml` 또는 워크플로 파일 자체가 바뀌면 실행된다. 수동 실행도 지원한다. PR에서는 실행하지 않는다.

- `build`는 `contents: read`로 소스를 받아 위의 `ci`와 `check`를 실행한다. Chrome으로 검사한 `playground/storybook-static/` 폴더의 내용만 그대로 업로드한다. Pages가 꺼져 있거나 다른 브랜치에서 수동 실행하면 여기서 끝난다. 워크플로는 Pages를 활성화하지 않는다.
- `deploy`만 `pages: write`와 `id-token: write`를 사용한다. 빌드와 업로드가 모두 성공하면 해당 실행에서 만든 산출물을 `github-pages` 환경에 배포한다. 진행 중인 배포는 취소하지 않는다. 대기 전후에 공개 저장소의 최신 `main`과 실행 커밋을 대조해 서로 다르면 배포를 건너뛴다.

### 승인 후 첫 배포

1. 공개할 예제와 사용 문서의 범위, Pages 활성화와 배포에 대한 승인을 먼저 받는다. 워크플로가 기본 브랜치 `main`에 반영됐고 저장소에서 GitHub Actions와 위 권한을 허용하는지 확인한다. 저장소의 공개 범위와 워크플로 기본 읽기 권한은 유지한다.
2. 저장소 관리자가 **Settings → Environments**에서 `github-pages` 환경을 만들거나 선택한다. **Deployment branches and tags → Selected branches and tags**에서 Branch `main`만 허용한다. **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 선택한다. 이후 관련 경로를 변경하는 `main` push도 자동 배포 대상이다.
3. 쓰기 권한이 있는 사용자가 **Actions → Deploy Playground → Run workflow**에서 Branch `main`을 선택해 새로 실행한다. 산출물의 기본 보존 기간은 **업로드 후 1일**이다. 환경 승인이 필요하면 산출물이 만료되기 전에 배포를 마칠 수 있도록 승인 시점을 조율한다.
4. **Deploy to GitHub Pages** 단계가 성공했는지 확인한다. `github-pages` 환경에 연결된 배포 주소(`page_url`)와 **Settings → Pages**에 표시된 주소를 대조한다. 기본 예상 주소는 `https://shy020501.github.io/shared-components/`이다. 실제 주소에서 첫 화면과 Story 새로고침, Controls와 Code가 동작하는지 확인한 뒤 [루트 README의 Frontend](../README.md#frontend)에서 미활성 안내를 검증한 주소의 **Live** 링크로 바꾼다. 로컬 실행 안내는 유지한다.

### 배포 실패와 생략 시 복구

- **산출물 만료** — 승인 대기 중 산출물이 만료되면 빌드 결과에 ID와 이름이 남아 있어도 **Deploy to GitHub Pages** 단계에서 해당 이름의 산출물을 찾지 못해 실패한다. `deploy`만 다시 실행해도 만료된 파일은 복구되지 않는다.
- **대기 중 `main` 변경** — 로그에 `Skipping deployment because main has moved.`가 남고 **Deploy to GitHub Pages** 단계가 생략된다. `deploy` 작업과 환경 이력이 성공으로 표시돼도 사이트는 갱신되지 않는다. 경로 필터 밖의 문서만 바뀌면 후속 실행도 생기지 않는다.

후속 배포가 없다면 위 3단계의 **Run workflow**에서 최신 `main`을 선택해 새 실행을 시작한다. 빌드·검사·업로드를 다시 진행하고 필요한 승인을 거친 뒤 4단계에 따라 실제 게시 여부를 확인한다.

## Story 추가

1. 등록된 React 항목의 `registry.yaml` 경로와 `component.yaml`의 `integration.package.name`, package.json의 이름·exports를 확인한다. 새 패키지는 [tsconfig.json](tsconfig.json)의 `compilerOptions.paths`에 `"@shared-components/sample": ["../components/frontend/sample/src/index.ts"]`처럼 한 번 연결한다. Vite도 이 매핑을 쓴다. 새 런타임 의존성이 필요하면 Playground 패키지와 잠금 파일, 필요한 외부 타입 경로도 함께 확인한다.
2. `stories/<registry_id>/*.stories.tsx` 한 파일에 CSF 3 메타와 Story를 작성한다. 폴더와 `example`에는 밑줄 ID, 메타 `id`에는 하이픈 ID를 쓴다. `title`은 기존 사이드바 그룹과 Registry의 영문 이름을 `/`로 잇는다. Story의 `name`은 짧은 한국어로 정한다. export 이름이 URL 접미사가 된다.
3. 화면·소스 생성기와 범위를 제한한 CSS 및 선언 파일은 Story 옆에 둔다. 필요한 데이터·입력 정규화·모의 처리는 `fixtures/<registry_id>/`에 둔다. 컴포넌트마다 `tests/<registry_id>/*.test.mjs`에 동작 검사를 작성한다. 전용 파일이 빠지면 `catalog`와 `test`가 실패한다. 기존 패키지에 시나리오만 추가할 때는 같은 CSF에 고유한 이름으로 내보내고 검사를 보강한다.
4. 위의 `check`를 실행한다. 사이드바에서 새 Story를 열고 Controls, Code, 사용 문서와 모바일 화면을 확인한다. 빌드 결과나 별도 Story 목록을 편집할 필요는 없다.

[기준 Story](stories/app_layout/AppLayout.stories.tsx)와 [소스 생성기](stories/app_layout/source.ts)를 참고한다. 아래는 [React 템플릿](../templates/component/react/)을 `sample`로 등록했을 때의 최소 예시다. 주소는 `?path=/story/sample--default`가 된다.

```tsx
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Counter } from '@shared-components/sample'
import { example } from '../../shared/example'

type Args = { label: string }
const meta = {
  id: 'sample',
  title: '입력/Sample',
  args: { label: '참석' },
  argTypes: { label: { control: 'text', table: { category: '공개 Props' } } },
  render: ({ label }) => <Counter label={label} />,
} satisfies Meta<Args>
export default meta

export const Default: StoryObj<typeof meta> = {
  name: '기본 · 참석 인원',
  parameters: example<Args>('sample', '버튼을 눌러 참석 인원을 늘리세요.', ({ label }) =>
    `import { Counter } from "@shared-components/sample"
export const page = <Counter label={${JSON.stringify(label)}} />`),
}
```

`tests/sample/counter.test.mjs`에서 실제 버튼을 눌러 인원 변화를 확인한다.

```js
export default async function counter({ openStory, page }) {
  await openStory('sample--default')
  await page.getByRole('button', { name: '참석 0', exact: true }).click()
  await page.getByRole('button', { name: '참석 1', exact: true }).waitFor()
}
```

- 기본은 원래 공개 API의 기본값과 디자인을 보존하고 소비자 슬롯을 채운다. 맞춤은 `Custom`에서 공개 변수·className·슬롯·렌더러로 구조를 바꾼다. 공개 Hook으로 별도 UI를 구성할 수 있을 때만 `Headless`를 추가한다. 나머지 시나리오는 고유한 영문 export 이름을 쓴다.
- Controls의 `table.category`에서 공개 Props, 호스트 설정, 디자인, 시뮬레이션을 구분한다. 의미 없는 제어는 숨긴다. 함수·객체는 제한된 프리셋으로 선택하고 잘못된 URL args와 경계를 정규화한다. 렌더와 Code가 같은 정규화 결과를 쓰도록 한다. 사용자 문자열은 코드에 넣기 전에 JSON.stringify로 인용한다.
- `example`의 첫 인자는 문서 폴더명, 둘째는 한 줄 안내, 셋째는 현재 args로 공개 import와 JSX 또는 Hook 코드를 만드는 함수다. 공통 미리보기가 화면과 같은 args로 코드를 생성하므로 이 함수는 부수 효과 없이 문자열을 반환해야 한다. Controls에는 기본형이나 기본형 배열을 쓴다. 조건부 입력은 항상 표시되는 상위 값으로 제어한다. 숨긴 입력은 화면 인자에서 빠지므로 Code는 상위 값과 현재 화면에 전달된 인자를 대조한다. 화면 조작을 Controls에 반영할 때는 `storybook/preview-api`의 useArgs를 쓴다.
- [공통 변수](shared/frame.css)의 `--pg-bg`, `--pg-surface`, `--pg-text`, `--pg-muted`, `--pg-line`, `--pg-accent`, `--pg-soft`, `--pg-radius`, `--pg-space`를 소비자 화면 안에서 사용한다. 예제 CSS는 도메인 고유 클래스 아래에 둔다. 공개 CSS 변수는 맞춤이나 명시적인 입력에만 적용하고 복사용 코드는 선택한 변수를 JSX에서 직접 적용하고 호스트 토큰의 대체값을 제공한다.
- 네트워크, 원격 글꼴, 실데이터 없이 로컬에서 동작하게 한다. 로딩·실패를 모의할 때는 다시 시도와 취소 경로를 제공한다. 초기화와 이탈 시 effect 정리 함수에서 이벤트 구독·타이머·미디어·객체 URL을 해제하고 진행 중 작업을 취소한다. 전역 변경은 복원한다.

## 검사 추가

Storybook 11.0.5에서 Code는 공개 `@storybook/addon-docs/blocks`의 `Source`에 확정된 TSX를 전달한다. 같은 코드가 다시 도착해도 강조기를 유지한다. 버전을 변경할 때는 첫 표시와 Copy 위치, Controls 변경·초기화당 응답 횟수, 기존 Controls 갱신에 사용한 `setAddonState`의 지원 여부를 확인한다. 이 메서드는 현재 지원 중단 예정이다.

`test`는 각 Story의 iframe과 Manager를 새 Chromium 컨텍스트에서 직접 열고 새로고침한다. [문서 검사](tests/integration/guides.mjs)는 원본 README를 Storybook의 Markdown으로 읽고 링크 대상과 파일·디렉터리를 대조한다. 링크 제목이나 코드 블록의 문법 예시는 경로로 세지 않는다. 새 폴더 링크는 끝에 `/`를 붙인다. 390px에서 문서별로 Tab·Shift+Tab을 눌러 링크와 닫기 버튼의 초점이 가려지지 않는지 확인한다. Escape로 닫으면 사용 문서 버튼으로 돌아간다.

예제는 여섯 화면 조건에서 가로 넘침·axe 규칙을 확인한다. 펼친 트리의 부모 이름에 자식 문구까지 합산한 axe 지적은 그대로 출력한 뒤, 자식 그룹과 장식을 제외한 부모 행 전체의 표시 문구와 접근성 이름을 별도로 대조한다. 여러 태그에 걸친 문구는 브라우저가 표시하는 띄어쓰기를 따른다. 자동 검사는 키보드·대비·캡처 검토를 보완한다.

[공통 검사](tests/integration/manager.mjs)는 표시된 크기·간격 슬라이더, 배치 라디오 또는 화면에 표시되는 문구의 텍스트·드롭다운·라디오 입력을 바꿔 실제 렌더와 Code → Copy, 초기화 결과를 확인한다. 다른 제어를 쓰는 예제라면 해당 동작에 맞게 검사를 확장한다. 초기·변경 코드는 공개 이름과 타입까지 검사한다. [즉시 복사 검사](tests/shared/code.test.mjs)는 File Preview에서 한글을 조합한 뒤 문구를 이어 입력하고, 미리보기나 기대 문구를 기다리지 않고 첫 Code와 실제 클립보드를 대조한다. Application Layout에서는 조건부 입력을 숨겼다가 다시 표시한 직후에도 같은 검사를 한다. [툴바 검사](tests/shared/toolbar.test.mjs)는 테마 전환으로 같은 코드가 도착해도 기존 코드 영역이 유지되는지 확인한다. 이어서 각 `*.test.mjs`의 기본 함수를 새 컨텍스트에서 실행한다. 페이지 예외, 콘솔 오류, 요청 실패, HTTP 오류와 허용 경로 밖 요청은 실패다. 잘못된 URL args를 넣는 경계 검사 등에서 발생한 경고는 로그로 확인한다.

```js
import assert from 'node:assert/strict'

export default async function layout({ page, baseURL, openStory, capture }) {
  await openStory('app-layout--default', { globals: 'theme:dark' })
  await page.getByRole('link', { name: '발행 예약' }).click()
  await page.getByText('주말의 섬 여행').waitFor()
  assert.equal(await page.getByRole('article').count(), 2)
  await capture('app-layout-scheduled')
  await page.goto(baseURL + '?path=/story/app-layout--custom')
  await page.frameLocator('#storybook-preview-iframe').locator('.desk-edition').waitFor()
}
```

`openStory(id, query?)`는 독립 iframe 문서를 연다. manager 검사는 `baseURL`에 상대 주소를 붙인다. [Controls 검사](tests/app_layout/controls.test.mjs)처럼 변경·초기화와 Code를 대조하고 [독립 화면 검사](tests/app_layout/layout.test.mjs)처럼 키보드, 좁은 화면과 잘못된 입력을 확인한다. 상태가 있는 예제는 이탈·재진입과 리소스 해제도 검사한다. [즉시 복사 검사](tests/app_layout/clipboard.test.mjs)는 격리 Chromium에서 화면 변경 직후 Code → Copy를 누르고 클립보드의 설정값을 대조한다. [복사본 검사](tests/app_layout/copied.mjs)는 Code 패널의 TSX를 Vite로 메모리에서 번들하고 별도 Chromium 페이지에서 실제 폭·간격·활성색과 탐색 전후의 본문 제목을 확인한다.
