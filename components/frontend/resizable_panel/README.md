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

Node.js ≥24, npm 11, React와 React DOM 각각 `^19.0.0` 한 쌍을 사용합니다. 호스트에서 ESM, TSX(react-jsx), 상대 CSS를 번들링하세요. 패키지 설치 시에도 이 모듈의 TSX를 변환 대상에 넣습니다. DOM, Grid, Flexbox, ResizeObserver, MutationObserver, Pointer Events와 inert를 사용하는 브라우저가 대상입니다.

- **소스 복사(기본)** · `src/` 전체를 선언 파일과 CSS까지 복사합니다. TypeScript paths와 번들러 별칭에서 `@shared-components/resizable-panel`을 복사본 `index.ts`에 연결하고 호스트에서 `npm install --save-exact --ignore-scripts --strict-peer-deps react-resizable-panels@4.27.3`을 실행합니다.
- **npm 패키지** · 이 디렉터리에서 `npm pack --ignore-scripts --offline`으로 만든 파일을 호스트로 옮기고 `npm install --ignore-scripts --strict-peer-deps ./shared-components-resizable-panel-0.1.0.tgz`를 실행합니다. 엔진이 함께 설치됩니다.

새 호스트에서는 먼저 `npm install --save-exact react@19.3.1 react-dom@19.3.1`을 실행합니다. 검증한 빌드 도구는 `npm install -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2`로 준비합니다. 호스트 잠금을 보관하고 `npm ls react react-dom react-resizable-panels --all`로 중복을 확인하세요. 빌드 결과는 정적 파일 읽기 권한으로 제공합니다. 실행 시 추가 환경변수·네트워크·저장소·시스템 서비스나 특정 CPU가 필요하지 않습니다.

## 크기와 상태

[명세](component.yaml)의 공개 이름은 `ResizablePanel`, `ResizablePanelProps`, `Sizes`입니다. 각 패널은 비어 있지 않은 고유한 문자열 `id`, 접근 가능한 이름 `label`, 호스트의 ReactNode `content`를 받습니다. 같은 패널의 ID를 안정적으로 유지하세요. 수평은 왼쪽에서 오른쪽, 수직은 위에서 아래로 배치합니다. 상위 요소에 `dir="rtl"`이 있어도 이 순서를 유지하고 주입한 내용에는 상위 글 방향을 적용합니다.

| 입력 | 생략 시 동작과 경계 |
| --- | --- |
| `panels` | 2개 이상 필요합니다. 각 `min`은 0, `max`는 100, `collapsible`은 false입니다. 펼친 경계가 0 ≤ min ≤ max ≤ 100이고 전체 최소 합 ≤ 100 ≤ 전체 최대 합이어야 합니다. |
| `orientation` | 기본 `horizontal`이며 `vertical`도 지원합니다. |
| `initialSizes` | 최초 배치입니다. 없으면 균등값을 경계로 제한한 뒤 남거나 모자란 몫을 조절 가능한 패널에 균등 재분배합니다. 이후 변경은 무시합니다. |
| `sizes` | 지정하면 이 제어값이 우선합니다. `initialSizes`는 읽지 않습니다. 제어를 해제하면 마지막 확정 배치로 이어집니다. |
| `onSizesChange(next)` | 키·버튼 조작 또는 포인터 조작 종료 시 달라진 전체 맵을 한 번 통지합니다. 초기 표시, 폭 변경, 같은 경계에서 반복, 외부 값 반영에는 호출하지 않습니다. 반환값은 사용하지 않습니다. |

`Sizes`는 `Readonly<Record<string, number>>`입니다. 모든 ID가 정확히 한 번씩 있는 맵으로 지정합니다. 24 CSS px씩인 분리선을 제외한 축을 100으로 보고 각 값은 0~100의 유한한 숫자로 지정합니다. 합계 100의 절대 오차는 1e-8까지 허용합니다. 엔진의 표시·조작 정밀도는 0.001%p이며 실제 픽셀에는 반올림 차이가 있습니다. 접근성 값은 반올림 잔여분까지 반영한 엔진 표시값입니다. 실제 입력·저장 맵은 표시용으로 반올림하지 않습니다. 0%로 표시되면 접힌 것으로 안내합니다. 표시값이 0%이거나 측정값이 0px이면 마운트를 유지하며 내용을 숨기고 초점 순서에서 제외합니다. 0%로만 표시 가능한 제약에서는 펼치기 요청 시 제한을 안내합니다. 일반 조절로 0까지 줄이지 않으려면 양수 min을 지정하세요. 접기 허용 시 0은 min 아래에서도 유효합니다.

- 패널 수, ID·라벨·구성 타입이 잘못되면 TypeError, 크기·경계나 복원 맵이 잘못되면 RangeError를 렌더 시 던집니다. 저장 데이터는 호스트에서 ID·합계·현재 제약을 검증한 후 넘기고 오류 경계에서 초기화 경로를 제공하세요. 비제어 상태에서 현재 값이 새 제약을 벗어나면 균등값을 재분배합니다.
- 접기는 해당 패널을 0으로 두고 이미 접힌 패널을 제외한 나머지에 공간을 나눕니다. 같은 ID 집합의 같은 마운트에서 펼칠 때는 접기 직전 **전체** 배치를 현재 제약으로 다시 검사합니다. 배분이나 복원이 불가능하면 배치와 이벤트 수를 유지하고 상태 영역에서 안내합니다. ID 순서 변경은 기록을 유지합니다. ID 추가·삭제 또는 React key 변경은 내용까지 새로 마운트합니다.
- 기록이 없으면 전 패널 균등 배치를 제약에 맞춥니다. 예를 들어 30/70과 45/55 각각에서 접은 뒤 0/100만 저장해 다시 마운트하면 기본 경계에서 둘 다 50/50으로 펼칩니다. 정확한 복원에는 마지막 펼침 맵을 따로 저장하고 `sizes`에 전달하세요. 구성요소 자체는 영속화하지 않습니다.
- 분리선을 움직이면 바로 앞 패널과 그 뒤의 패널들이 공간을 주고받습니다. 그보다 앞선 패널은 그대로 둡니다. 예를 들어 40/30/30에서 마지막 패널의 최소가 30이고 접기가 허용되면 두 번째 분리선의 End는 40/60/0을 제안합니다.
- 뒤쪽 패널들의 펼침 범위와 접을 수 있는 패널의 0을 함께 고려합니다. 분리선 앞 패널의 목표를 정한 다음 뒤쪽 패널에 가까운 순으로 배분하되 남은 패널이 받아야 할 공간을 남깁니다. 필요하면 뒤쪽끼리도 몫을 조정합니다. 예를 들어 60/40/0에서 첫 패널의 최소가 30, 둘째 최대가 55, 접힌 셋째의 펼침 범위가 25~30이면 첫 분리선의 Home으로 30/45/25에 도달합니다.
- 접기 제약으로 연속해서 움직일 수 없는 곳에서 포인터는 가장 가까운 유효 위치를 가리킵니다. 두 위치가 같은 거리라면 앞 패널의 크기가 작은 쪽을 택합니다. 방향키는 해당 방향으로 5%p 이동한 지점에 가장 가까운 다음 유효 크기를 택합니다. Home·End와 접근성 최소·최대는 도달 가능한 양끝입니다. 접기 버튼은 나머지 패널 전체에 재배분합니다.
- 포인터 이동 중에는 분리선 미리보기를 표시합니다. 취소 시 마지막 유효 미리보기까지 반영합니다. 제어 모드에서 통지는 제안이며 호스트가 다음 `sizes`에 반영해야 확정됩니다. 생략하거나 거부하면 기존 확정값을 유지합니다. 드래그 중 확정 비율·패널 순서·제약·축이 바뀌거나 조절이 보류되면 캡처와 미리보기를 해제합니다. 그 뒤 원래 값으로 돌아오거나 키를 눌러도 이전 포인터 조작을 반영하지 않습니다. 창의 초점을 잃거나 페이지가 숨겨지는 pagehide 시점에도 조작을 폐기합니다. 콜백에서 발생하는 예외 처리는 호스트 책임입니다.
- 공간이 줄어도 비율과 제약을 유지하며 큰 내용은 패널 내부에서 두 축 모두 터치나 휠로 스크롤합니다. 분리선만으로 가용 축을 채우거나 넘으면 루트에서 스크롤을 허용하고 조절을 보류합니다. 공간이 돌아오면 조절을 재개합니다.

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

`className`은 루트에 추가합니다. `.notes { --sc-panel-height: 26rem; --sc-panel-track: #ccfbf1; }`처럼 지정합니다. 공개 변수는 하위 요소에 상속됩니다. 기본값은 높이 `--sc-panel-height` 20rem, 분리선 배경 `--sc-panel-track` #e2e8f0, 장식색 `--sc-panel-grip` #334155, 초점과 미리보기 `--sc-panel-focus` #1d4ed8입니다. 버튼은 이 높이에 포함됩니다. 상태 안내는 분할 크기를 바꾸지 않도록 분할 영역 다음에 표시하며 루트 안에서 스크롤해 읽을 수 있습니다. [맞춤 스타일](examples/extended.css)의 대비를 호스트 테마에서 확인하세요.

| 책임 | 기본 및 맞춤 화면 |
| --- | --- |
| 구성요소 | 분리선·버튼·ref와 포커스 표시, 분리선 앞 패널의 이름·연결·현재값과 유효 최소·최대, 분할 축과 직교하는 선 방향, 상태 안내를 유지합니다. Tab으로 이동하고 축 방향 화살표로 보통 5%p, Home/End로 경계까지 이동합니다. 접기 가능한 앞 패널은 Enter로 전환합니다. 접기 버튼은 Enter나 Space로 조작합니다. 외부 값으로 숨기는 내용에 초점이 있다면 펼치기 버튼이나 인접 분리선으로 옮깁니다. 다른 곳에 있던 초점은 유지합니다. |
| 호스트 | `renderHandle({beforeId, afterId, orientation, sizes})`는 기본 점 장식을 대체하는 순수 함수입니다. 반환한 ReactNode는 보조기술과 포인터에서 제외되는 장식이므로 조작 요소를 넣지 않습니다. 내용의 접근성·번역·화면 이동 후 초점·크기 저장은 호스트가 맡습니다. |

조작 요소의 구조와 이벤트는 두 방식 모두 같습니다. 별도의 Headless API, 도킹·다중 창, 서버 렌더링과 React Native는 지원하지 않습니다. 호스트 콘텐츠와 입력 데이터는 신뢰할 수 있는 React 값이어야 합니다. 문자열을 HTML로 해석하지 않습니다.

## 엔진과 운영 비용

[react-resizable-panels](https://github.com/bvaughn/react-resizable-panels) 4.27.3의 Group·Panel·Separator가 측정, 제약 검증, 실제 배치, 분리선의 역할·방향·연결·현재값과 초점을 담당합니다. 퍼센트에 %를 붙여 픽셀 입력과 구분합니다.

이 버전은 드래그 중 제거되면 문서의 다음 클릭을 잠시 차단합니다. 또 `Panel.resize`는 뒤쪽 패널을 접기 전에 앞쪽에서 공간을 가져올 수 있어 사용자가 잡은 분리선이 움직이지 않을 수 있습니다. 그래서 분리선의 표준 Pointer Events로 캡처와 미리보기를 관리합니다. 포인터와 방향키·Home·End는 선택한 경계에서 같은 계산으로 전체 맵을 제안합니다. 처리한 키는 기본 동작을 막아 중복 조절을 방지합니다. 확정된 맵은 `Group.setLayout`으로 적용합니다. 접기 간격 때문에 엔진이 안내한 최소·최대와 실제 이동 범위가 다르면 분리선의 두 한도만 보정합니다.

별도 전이 런타임 의존성이 없고 React/DOM 18·19를 지원합니다. 2026-12-12 UTC에 게시된 MIT 버전이며 번들에 저작권과 라이선스 고지를 보존하세요. [보안 정책](https://github.com/bvaughn/react-resizable-panels/security)에 명시적인 지원 기간은 확인되지 않았습니다. 갱신 시 공지·라이선스와 호스트 잠금을 확인하고 두 반입을 재검증합니다.

- 패널 수 n에 대해 현재 맵은 O(n)이며 접힌 ID마다 직전 전체 맵 하나를 유지해 최대 O(n²)입니다. 균등 재배분은 최악 O(n²)입니다. 접힌 내용의 구독이나 작업 중단은 해당 콘텐츠 소유자가 결정합니다.
- 배치나 제약이 바뀌면 뒤쪽 패널들의 최소·최대 합을 한 번 계산합니다. 분리선의 접근성 범위에는 도달 가능한 양끝만 조회하고, 실제 조절 시에만 뒤 패널에 크기를 배분합니다. 경계 합만으로 답이 정해지면 조합을 탐색하지 않습니다.
- 목표가 접힘 간격에 걸리면 겹치는 구간을 병합해 표 하나에 최대 1,024개를 저장합니다. 같은 배치의 분리선들은 하나의 캐시를 공유합니다. 표에 들어가지 않은 패널은 펼칠 개수별로 탐색하고, 목표에 더 가까워질 수 없는 가지를 제외합니다. 표의 양옆 후보는 이진 검색으로 찾습니다. 이 조회에 필요한 공간은 패널 수에 비례하는 작업 공간과 크기가 제한된 구간 표입니다. 서로 다른 고정 크기의 조합에서는 정확한 최근접 위치를 찾는 시간이 최악에는 지수적으로 증가합니다. 호스트의 실제 배치에서 마운트·복원·연속 입력 지연을 확인하세요.
- 인스턴스마다 MutationObserver로 자기 분리선의 크기 속성만 추적하고 창에서 자신의 분리선에 대한 pointerdown과 창의 blur·pagehide를 관찰합니다. 제거하면 이 리스너와 기록·관찰자·포인터 캡처를 회수하고 마지막 그룹에서 엔진의 문서·창 리스너를 해제합니다. `disableCursor`로 전역 커서 규칙을 끕니다. Chrome에서는 첫 포인터 조작 후 엔진이 문서당 빈 adoptedStyleSheet 하나를 캐시합니다. 호스트 규칙과 커서를 바꾸지 않으며 다른 인스턴스와 공유하는 시트는 제거하지 않습니다.
- esbuild 0.28.2 ESM 최소화와 gzip -9n으로 측정한 JS/CSS는 React·DOM 제외 진입점 22,505/638 B, React·DOM 포함 기본 예제 91,489/638 B, 확장 예제 91,774/685 B입니다. 호스트의 번들 분할과 압축 방식에 따라 달라집니다.

## 검증

저장소의 검증 도구 환경에서 이 디렉터리를 기준으로 실행합니다.

```sh
python ../../../scripts/validate_registry.py --component resizable_panel
python ../../../scripts/verify_components.py --component resizable_panel
python ../../../scripts/verify_portability.py --component resizable_panel
node --max-old-space-size=320 tests/layout.mjs
bash tests/browser.sh
```

마지막 명령은 Linux의 bubblewrap과 Chrome을 사용합니다. 필요하면 실행 파일을 `CHROMIUM_PATH`로 지정합니다. npm 공개 Registry에서 준비한 후 시스템 도구·브라우저·캐시와 검증 도구 및 해당 소비자만 마운트하고 외부망을 차단합니다. 각 방식에서 strict 타입·번들, 두 예제(각각 탐색부터 완료까지 10초 제한)와 320/1280px 입력·접근성 트리·해제를 확인합니다. 464/516px 화면에서 세 패널의 두 분리선 위치, 고정·접기 제약, RTL 제어형 복원과 통지 맵도 대조합니다. 여러 접기 제약이 겹칠 때 연속 이동의 미리보기, 실제 치수, Home·End와 접근성 트리의 경계를 비교합니다. 21~23개 패널에서는 실제 마운트·제어값 교체·연속 조절의 지연과 페이지 힙, 제거 후 회수를 측정합니다. Node 시험은 소규모 완전열거와 23개 패널의 정확한 분수 크기, 같은 제약을 반복한 97개 패널을 대조합니다. 터치는 Chrome의 입력 에뮬레이션입니다. 실제 모바일 기기와 보조기기, 다른 브라우저·운영체제와 모든 허용 버전은 검증하지 않았습니다.
