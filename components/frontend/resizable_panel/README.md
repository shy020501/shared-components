# Resizable Panel 0.1.0

목록과 본문처럼 같은 화면을 나눠 쓰는 React Web 콘텐츠에 적용합니다. 다음 예제는 분리선 폭을 뺀 공간을 30%와 70%로 나눕니다. **목록 접기**를 누르면 본문이 100%를 쓰고 **목록 펼치기**로 30/70을 복원합니다.

```tsx
import { ResizablePanel } from "@shared-components/resizable-panel";

const view = <ResizablePanel
  panels={[
    { id: "left", label: "목록", content: <p>문서 목록</p>, collapsible: true },
    { id: "right", label: "본문", content: <article>선택한 문서</article> },
  ]}
  initialSizes={{ left: 30, right: 70 }}
/>;
```

[기본 예제](examples/basic.tsx)는 크기 한도를 지정합니다. [확장 예제](examples/extended.tsx)는 개요·내용·참조를 세로로 쌓고 현재 비율과 마지막 펼침 비율을 따로 보관합니다. 두 예제 모두 비어 있는 `<div id="root"></div>`가 있는 페이지에서 해당 모듈의 `verify()`를 한 번 호출하면 조작을 확인하고 화면을 남깁니다.

## 호스트에 가져오기

Node.js ≥24, npm 11, React와 React DOM 각각 `^19.0.0` 한 쌍을 사용합니다. 호스트에서 ESM, TSX(react-jsx), 상대 CSS를 번들링하세요. 패키지 설치 시에도 이 모듈의 TSX를 변환 대상에 넣습니다. DOM, Grid, Flexbox, ResizeObserver, Pointer Events와 inert를 사용하는 브라우저가 대상입니다.

- **소스 복사(기본)** · `src/` 전체를 선언 파일과 CSS까지 복사합니다. TypeScript paths와 번들러 별칭에서 `@shared-components/resizable-panel`을 복사본 `index.ts`에 연결하고 호스트에서 `npm install --save-exact --ignore-scripts --strict-peer-deps react-resizable-panels@4.27.3`을 실행합니다.
- **npm 패키지** · 이 디렉터리에서 `npm pack --ignore-scripts --offline`으로 만든 파일을 호스트로 옮기고 `npm install --ignore-scripts --strict-peer-deps ./shared-components-resizable-panel-0.1.0.tgz`를 실행합니다. 엔진이 함께 설치됩니다.

새 호스트에서는 먼저 `npm install --save-exact react@19.3.1 react-dom@19.3.1`을 실행합니다. 검증한 빌드 도구는 `npm install -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2`로 준비합니다. 호스트 잠금을 보관하고 `npm ls react react-dom react-resizable-panels --all`로 중복을 확인하세요. 빌드 결과는 정적 파일 읽기 권한으로 제공합니다. 실행 시 추가 환경변수·네트워크·저장소·시스템 서비스나 특정 CPU가 필요하지 않습니다.

## 크기와 상태

[명세](component.yaml)의 공개 이름은 `ResizablePanel`, `ResizablePanelProps`, `Sizes`입니다. 각 패널은 비어 있지 않은 고유한 문자열 `id`, 접근 가능한 이름 `label`, 호스트의 ReactNode `content`를 받습니다. 같은 패널의 ID를 안정적으로 유지하세요. 수평은 왼쪽에서 오른쪽, 수직은 위에서 아래로 배치합니다.

| 입력 | 생략 시 동작과 경계 |
| --- | --- |
| `panels` | 2개 이상 필요합니다. 각 `min`은 0, `max`는 100, `collapsible`은 false입니다. 펼친 경계가 0 ≤ min ≤ max ≤ 100이고 전체 최소 합 ≤ 100 ≤ 전체 최대 합이어야 합니다. |
| `orientation` | 기본 `horizontal`이며 `vertical`도 지원합니다. |
| `initialSizes` | 최초 배치입니다. 없으면 균등값을 경계로 제한한 뒤 남거나 모자란 몫을 조절 가능한 패널에 균등 재분배합니다. 이후 변경은 무시합니다. |
| `sizes` | 지정하면 이 제어값이 우선합니다. `initialSizes`는 읽지 않습니다. 제어를 해제하면 마지막 확정 배치로 이어집니다. |
| `onSizesChange(next)` | 키·버튼 조작 또는 포인터 조작 종료 시 달라진 전체 맵을 한 번 통지합니다. 초기 표시, 폭 변경, 같은 경계에서 반복, 외부 값 반영에는 호출하지 않습니다. 반환값은 사용하지 않습니다. |

`Sizes`는 `Readonly<Record<string, number>>`입니다. 모든 ID가 정확히 한 번씩 있는 맵으로 지정합니다. 24 CSS px씩인 분리선을 제외한 축을 100으로 보고 각 값은 0~100의 유한한 숫자로 지정합니다. 합계 100의 절대 오차는 1e-8까지 허용합니다. 엔진의 표시·조작 정밀도는 0.001%p이며 실제 픽셀에는 반올림 차이가 있습니다. 0이면 내용을 숨기되 마운트는 유지합니다. 일반 조절로 0까지 줄이지 않으려면 양수 min을 지정하세요. 접기 허용 시 0은 min 아래에서도 유효합니다.

- 패널 수, ID·라벨·구성 타입이 잘못되면 TypeError, 크기·경계나 복원 맵이 잘못되면 RangeError를 렌더 시 던집니다. 저장 데이터는 호스트에서 ID·합계·현재 제약을 검증한 후 넘기고 오류 경계에서 초기화 경로를 제공하세요. 비제어 상태에서 현재 값이 새 제약을 벗어나면 균등값을 재분배합니다.
- 접기는 해당 패널을 0으로 두고 이미 접힌 패널을 제외한 나머지에 공간을 나눕니다. 같은 ID 집합의 같은 마운트에서 펼칠 때는 접기 직전 **전체** 배치를 현재 제약으로 다시 검사합니다. 배분이나 복원이 불가능하면 배치와 이벤트 수를 유지하고 상태 영역에서 안내합니다. ID 순서 변경은 기록을 유지합니다. ID 추가·삭제 또는 React key 변경은 내용까지 새로 마운트합니다.
- 기록이 없으면 전 패널 균등 배치를 제약에 맞춥니다. 예를 들어 30/70과 45/55 각각에서 접은 뒤 0/100만 저장해 다시 마운트하면 기본 경계에서 둘 다 50/50으로 펼칩니다. 정확한 복원에는 마지막 펼침 맵을 따로 저장하고 `sizes`에 전달하세요. 구성요소 자체는 영속화하지 않습니다.
- 포인터 이동 중에는 분리선 미리보기를 표시합니다. 취소 시 마지막 유효 미리보기까지 반영합니다. 제어 모드에서 통지는 제안이며 호스트가 다음 `sizes`에 반영해야 확정됩니다. 생략하거나 거부하면 기존 확정값을 유지합니다. 드래그 중 다른 제어값이 들어오면 이전 제안을 버립니다. 콜백에서 발생하는 예외 처리는 호스트 책임입니다.
- 공간이 줄어도 비율과 제약을 유지하며 큰 내용은 패널 내부에서 스크롤합니다. 분리선만으로 가용 축을 채우거나 넘으면 루트에서 스크롤을 허용하고 조절을 보류합니다. 공간이 돌아오면 조절을 재개합니다.

## 맞춤 배치와 접근성

```tsx
import { useState } from "react";
import { ResizablePanel, type Sizes } from "@shared-components/resizable-panel";

function Notes() {
  const [sizes, setSizes] = useState<Sizes>({ draft: 65, refs: 35 });
  return <ResizablePanel className="notes" orientation="vertical"
    panels={[{ id: "draft", label: "초안", content: <textarea aria-label="초안 편집" /> },
             { id: "refs", label: "참고", content: "문서", collapsible: true }]}
    sizes={sizes} onSizesChange={setSizes}
    renderHandle={({ beforeId, sizes }) => <strong>{Math.round(sizes[beforeId])}%</strong>} />;
}
```

`className`은 루트에 추가합니다. `.notes { --sc-panel-height: 26rem; --sc-panel-track: #ccfbf1; }`처럼 지정합니다. 공개 변수는 하위 요소에 상속됩니다. 기본값은 높이 `--sc-panel-height` 20rem, 분리선 배경 `--sc-panel-track` #e2e8f0, 장식색 `--sc-panel-grip` #334155, 초점과 미리보기 `--sc-panel-focus` #1d4ed8입니다. 버튼과 안내 영역도 높이에 포함됩니다. [맞춤 스타일](examples/extended.css)의 대비를 호스트 테마에서 확인하세요.

| 책임 | 기본 및 맞춤 화면 |
| --- | --- |
| 구성요소 | 분리선·버튼·ref와 포커스 표시, 분리선 앞 패널의 이름·연결·현재값과 유효 최소·최대, 분할 축과 직교하는 선 방향, 상태 안내를 유지합니다. Tab으로 이동하고 축 방향 화살표로 보통 5%p, Home/End로 경계까지 이동합니다. 접기 가능한 앞 패널은 Enter로 전환합니다. 접기 버튼은 Enter나 Space로 조작합니다. |
| 호스트 | `renderHandle({beforeId, afterId, orientation, sizes})`는 기본 점 장식을 대체하는 순수 함수입니다. 반환한 ReactNode는 보조기술과 포인터에서 제외되는 장식이므로 조작 요소를 넣지 않습니다. 내용의 접근성·번역·화면 이동 후 초점·크기 저장은 호스트가 맡습니다. |

조작 요소의 구조와 이벤트는 두 방식 모두 같습니다. 별도의 Headless API, 도킹·다중 창, 서버 렌더링과 React Native는 지원하지 않습니다. 호스트 콘텐츠와 입력 데이터는 신뢰할 수 있는 React 값이어야 합니다. 문자열을 HTML로 해석하지 않습니다.

## 엔진과 운영 비용

[react-resizable-panels](https://github.com/bvaughn/react-resizable-panels) 4.27.3의 Group·Panel·Separator가 측정, 키보드와 포인터 조절, 접기 경계 및 ARIA를 담당합니다. 퍼센트에 %를 붙여 픽셀 입력과 구분합니다. ID와 제약 검증, 전체 맵 복원, 제어값 확정과 반향 방지, 공간 부족 안내는 이 구성요소가 맡습니다. 별도 전이 런타임 의존성이 없고 React/DOM 18·19를 지원합니다. 2026-12-12 UTC에 게시된 MIT 버전이며 번들에 저작권과 라이선스 고지를 보존하세요. [보안 정책](https://github.com/bvaughn/react-resizable-panels/security)에 명시적인 지원 기간은 확인되지 않았습니다. 갱신 시 공지·라이선스와 호스트 잠금을 확인하고 두 반입을 재검증합니다.

- 패널 수 n에 대해 현재 맵은 O(n)이며 접힌 ID마다 직전 전체 맵 하나를 유지해 최대 O(n²)입니다. 경계 재분배도 최악 O(n²)입니다. 여러 패널의 고정된 작업 화면용으로 2·3개를 검증했습니다. 접힌 내용의 구독이나 작업 중단은 해당 콘텐츠 소유자가 결정합니다.
- 제거하면 기록과 관찰자, 포인터 캡처를 회수하고 마지막 그룹에서 엔진의 문서·창 리스너를 해제합니다. `disableCursor`로 전역 커서 규칙을 끕니다. Chrome에서는 첫 포인터 조작 후 엔진이 문서당 빈 adoptedStyleSheet 하나를 캐시합니다. 호스트 규칙과 커서를 바꾸지 않으며 다른 인스턴스와 공유하는 시트는 제거하지 않습니다.
- esbuild 0.28.2 ESM 최소화와 gzip으로 측정한 JS/CSS는 React·DOM 제외 진입점 20,154/480 B, React·DOM 포함 기본 예제 89,362/480 B, 확장 예제 89,621/526 B입니다. 호스트의 번들 분할과 압축 방식에 따라 달라집니다.

## 검증

저장소의 검증 도구 환경에서 이 디렉터리를 기준으로 실행합니다.

```sh
python ../../../scripts/validate_registry.py --component resizable_panel
python ../../../scripts/verify_components.py --component resizable_panel
python ../../../scripts/verify_portability.py --component resizable_panel
bash tests/browser.sh
```

마지막 명령은 Linux의 bubblewrap과 Chrome을 사용합니다. 필요하면 실행 파일을 `CHROMIUM_PATH`로 지정합니다. npm 공개 Registry에서 준비한 후 원본과 네트워크를 가린 소비자에서 각 방식의 strict 타입·번들, 두 예제와 320/1280px 입력·접근성 트리·해제를 확인합니다. 터치는 Chrome의 입력 에뮬레이션입니다. 실제 모바일 기기와 보조기기, 다른 브라우저·운영체제와 모든 허용 버전은 검증하지 않았습니다.
