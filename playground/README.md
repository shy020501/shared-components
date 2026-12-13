# Shared Components Playground

Storybook 사이드바에서 **화면 구성 → Application Layout → 기본 · 원고 관리**를 연다.
메뉴에서 발행 단계를 바꾼 뒤 Controls에서 배치와 폭을 조정한다. 좁은 화면에서는 메뉴를 펼치고 Tab, Escape로 초점 복귀를 확인한다.
**맞춤 · 표지 편집**은 헤더와 보조 영역, 첫 원고의 배치, 탐색 링크 내부를 바꾼다. 이 Component에는 공개 Headless Hook이 없다.

- 툴바의 Viewport size에서 모바일 390px, 태블릿 768px, 데스크톱 1280px 또는 원래 크기를 선택한다. 테마는 예제의 라이트·다크 표면을 전환한다.
- **Code**에서 현재 설정의 공개 import와 JSX를 복사한다. Application Layout은 선택한 공개 CSS 변수를 바깥 div의 style로 적용한다. Code에는 원고 본문의 제목과 맞춤 첫 원고의 소개만 담고 표지 삽화와 편집실 전용 스타일은 생략한다. **사용 문서**는 같은 버전의 README를 로컬에서 읽는다. GitHub 원문과 문서 안의 저장소 링크를 직접 열 때만 인터넷이 필요하다.
- **Reset controls**는 해당 Story의 args를 복구하고 예제를 다시 마운트한다. 화면 폭과 테마는 Storybook의 전역 선택으로 유지된다. 전환 폭은 1 이상의 정수(px)로 입력한다. 숫자 입력란을 비워도 이전 값이 남을 수 있으므로 기본 48rem으로 돌아갈 때는 Reset controls를 누른다.

## 실행과 CI

Node 24, npm 11, Chromium 계열 브라우저가 필요하다. 저장소 루트에서 실행한다.

```sh
npm --prefix playground ci --ignore-scripts --strict-peer-deps
npm --prefix playground run dev
```

개발 주소는 http://127.0.0.1:6006/ 이다. 브라우저 자동 실행과 텔레메트리는 꺼져 있다. 개발 서버를 검사하려면 별도 명령에서 환경 변수 `PLAYGROUND_URL`을 해당 주소(끝에 / 포함)로 지정하고 `npm --prefix playground test`를 실행한다. 종료는 Ctrl+C로 한다.

```sh
npm --prefix playground ci --ignore-scripts --strict-peer-deps
npm --prefix playground ls react react-dom --all
npm --prefix playground run check
```

`check`는 `typecheck`(strict, noEmit), `entries`(14개 공개 이름과 React·DOM 경로 대조), `build`(정적 Storybook), `test`(Chromium)를 실행한다.
CI에서는 `PLAYGROUND_URL`을 비워 둔다. `test`가 Vite preview로 `storybook-static/`을 임시 로컬 포트의 `/shared-components/` 아래에 서빙하고 종료한다. 배포할 때는 해당 폴더의 **내용**을 프로젝트 하위 경로에 그대로 놓는다. 이 명령은 발행하지 않는다. 예제 전용 호스트를 공개 Component로 잘못 기재하지 않도록 Storybook의 componentsManifest는 생성하지 않는다.

`playwright-core`는 브라우저를 다운로드하지 않는다. PATH의 chromium, chromium-browser, google-chrome이나 macOS·Windows의 일반 설치 경로를 사용한다. 다른 경로는 `CHROMIUM_PATH`에 실행 파일을 지정한다. `CAPTURE_DIR`을 지정할 때만 PNG를 저장한다.

[tsconfig.json](tsconfig.json)의 공개 이름과 [Vite 설정](.storybook/packages.ts)은 같은 package.json exports와 src/index.ts를 사용한다. 호스트 잠금으로 런타임과 타입을 고정하고 Vite에서 호스트 의존성을 중복 제거한다. 루트나 개별 Component 설치, npm link, 패키지 발행은 필요 없다. 버전은 [package.json](package.json)에 고정한다.

## Story 추가

공통 설정과 Component를 수정하지 않고 아래 세 곳에만 추가한다. registry ID는 밑줄, CSF meta.id는 하이픈을 쓴다.

| 경로 | 내용 |
| --- | --- |
| `stories/<registry_id>/*.stories.tsx` | CSF 3 파일 하나, 같은 폴더에 화면·코드 생성기·범위 제한 CSS와 해당 CSS의 .d.ts |
| `fixtures/<registry_id>/` | 로컬 데이터와 호스트 프리셋, 입력 정규화, 모의 처리 |
| `tests/<registry_id>/*.test.mjs` | 아래 형식의 Playwright 검사 |

`title`은 그룹명/영문 Component 이름으로 쓴다. 기본 Story를 먼저 내보낸다. export 이름이 URL의 접미사가 된다. 예를 들어 `id: 'app-layout'`과 `Default`는 `app-layout--default`다. `name`은 한국어로 짧게 쓴다.

| 그룹 | registry ID |
| --- | --- |
| 화면 구성 | app_layout, resizable_panel |
| 탐색 | command_palette, tree_view, url_state |
| 입력 | form_system, date_time_picker, search_selection, stepper |
| 데이터 | data_table, drag_drop |
| 파일 | file_upload, file_preview |
| 피드백 | feedback |

[기준 Story](stories/app_layout/AppLayout.stories.tsx)와 [소스 생성기](stories/app_layout/source.ts)를 참고한다. 아래는 공개 Props 하나를 쓰는 최소 예시다.

```tsx
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppLayout } from '@shared-components/app-layout'
import { example } from '../../shared/example'

type Args = { header: string }
const meta = {
  id: 'app-layout',
  title: '화면 구성/Application Layout',
  args: { header: '편집실' },
  argTypes: { header: { control: 'text', table: { category: '공개 Props' } } },
  render: ({ header }) => <AppLayout header={header}>오늘의 원고</AppLayout>,
} satisfies Meta<Args>
export default meta

export const Default: StoryObj<typeof meta> = {
  name: '기본 · 원고 관리',
  parameters: example<Args>('app_layout', '편집실 이름을 바꿔 보세요.', ({ header }) =>
    `import { AppLayout } from "@shared-components/app-layout"
export const page = <AppLayout header={${JSON.stringify(header)}}>오늘의 원고</AppLayout>`),
}
```

- 기본은 원래 공개 API의 기본값과 디자인을 보존하고 소비자 슬롯을 채운다. 맞춤은 `Custom`에서 공개 변수·className·슬롯·렌더러로 구조를 바꾼다. 공개 Hook으로 별도 UI를 구성할 수 있을 때만 `Headless`를 추가한다. 나머지 시나리오는 고유한 영문 export 이름을 쓴다.
- Controls의 `table.category`에서 공개 Props, 호스트 설정, 디자인, 시뮬레이션을 구분한다. 의미 없는 제어는 숨긴다. 함수·객체는 제한된 프리셋으로 선택하고 잘못된 URL args와 경계를 정규화한다. 렌더와 Code가 같은 정규화 결과를 쓰도록 한다. 사용자 문자열은 코드에 넣기 전에 JSON.stringify로 인용한다.
- `example`의 첫 인자는 문서 폴더명, 둘째는 한 줄 안내, 셋째는 현재 args로 공개 import와 JSX 또는 Hook 코드를 만드는 함수다. 공통 미리보기가 화면을 반영하는 시점에 같은 args로 기본 Code 패널을 갱신하므로 이 함수는 부수 효과 없이 문자열을 반환해야 한다. 화면 조작을 Controls에 반영할 때는 `storybook/preview-api`의 useArgs를 쓴다.
- [공통 변수](shared/frame.css)의 `--pg-bg`, `--pg-surface`, `--pg-text`, `--pg-muted`, `--pg-line`, `--pg-accent`, `--pg-soft`, `--pg-radius`, `--pg-space`를 소비자 화면 안에서 사용한다. 예제 CSS는 도메인 고유 클래스 아래에 둔다. 공개 CSS 변수는 맞춤이나 명시적인 입력에만 적용하고 복사용 코드는 선택한 변수를 JSX에서 직접 적용하고 호스트 토큰의 대체값을 제공한다.
- 네트워크, 원격 글꼴, 실데이터 없이 로컬에서 동작하게 한다. 로딩·실패를 모의할 때는 다시 시도와 취소 경로를 제공한다. 초기화와 이탈 시 effect 정리 함수에서 이벤트 구독·타이머·미디어·객체 URL을 해제하고 진행 중 작업을 취소한다. 전역 변경은 복원한다.

## 검사 추가

`test`는 index.json에 등록된 모든 Story를 각각 새 Chromium 컨텍스트로 열고 화면과 문서 ID를 확인한다. 이어서 각 검사 파일의 기본 함수를 새 컨텍스트에서 한 번씩 실행한다. 브라우저 오류와 로컬 경로 밖 요청은 실패다.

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
