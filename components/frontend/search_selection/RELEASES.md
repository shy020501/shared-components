# Search & Selection 배포 이력

## search_selection 0.1.0 · 2026-12-13

첫 배포 기준은 `shy020501/shared-components`의 `4eca908c02735c57c9fc35a16366ed4e510fb1d9`, 경로는 `components/frontend/search_selection`이다. Git에서 재빌드하는 로컬 기준본이며 외부 레지스트리에 발행하지 않았다.

| 항목 | 기준 |
| --- | --- |
| 기본 소스 복사 | `src/` 전체, Git tree `0f132e78c8471f77f778f31ee2494fce8409f850` |
| npm 패키지 | `@shared-components/search-selection`, `shared-components-search-selection-0.1.0.tgz` |
| SHA-256 | `42eae07738abd34a200a50f5effa33d85ad2baf9673ccf9f8d33621b871166d5` |
| 도구와 잠금 | Ubuntu 22.04.5 x86-64, Node.js 24.23.0, npm 11.21.3, 기준 커밋의 항목·저장소 루트 package.json 및 package-lock.json v3 |
| 검증 환경 | CPython 3.13.18, React·React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0, Google Chrome 158.0.8127.107 |

[공개 계약](component.yaml)의 SearchSelection, useSearchSelection과 세 타입을 제공한다. 빈 검색어와 단일 선택이 기본이다. 검색 실패나 잘못된 후보 집합은 선택을 유지하고 오류를 알린다. [검색 수명·스타일·호스트 책임](README.md)을 확인한다. Node ≥24, React와 React DOM 각각 `^19.0.0` 한 쌍을 요구한다. 추가 런타임과 다른 Component 의존은 없다. 이전 버전에서 이행할 작업은 없다.

출시 전 검토에서 목록 내부와 화면 가장자리의 스크롤 및 보조키 편집을 보완했다. 입력과 활성 후보가 동시에 보일 수 없는 경우에는 입력을 우선한다. 검색 안내 여부를 나타내는 `showStatus`와 선택적인 `getRemoveLabel`을 제공한다. 후보가 없을 때는 목록을 숨기고 안내만 표시한다. 검색 안내 중에는 Enter가 상위 폼을 암묵적으로 제출하지 않는다. 기본 제거 이름과 필수 입력은 유지한다.

개별 Registry·Component·Portability 검사와 Vitest 45건을 통과했다. 소스와 npm 양쪽에서 strict 타입 검사, 번들, 기본·확장 예제와 [브라우저 시험](tests/browser.mjs)을 실행했다. 320px·1280px에서 기본·렌더러 교체·Hook 화면의 검색 역전, 키보드와 포인터, 초점 및 선택 결과를 비교했다. 320×240에서는 페이지 상단과 하단, 별도 스크롤 영역에서 후보 40개의 처음과 끝으로 이동하며 입력 윤곽과 활성 후보가 함께 보이는지 확인했다. 태그 9개에 키보드로 접근했다. 폼에서는 기존 선택을 둔 검색 중 제출 0회, Escape 뒤 Enter와 명시적 제출 각 1회를 확인했다. React와 DOM을 제외하고 공개 진입점을 최소화한 뒤 gzip한 결과는 JS 2,626바이트와 CSS 539바이트였다. 확인한 Chrome의 합성 조합·터치 이벤트와 접근성 트리로 범위를 한정한다. 실제 입력기·모바일 기기·화면 읽기 프로그램, 다른 OS·브라우저, 모든 허용 버전과 전체 카탈로그 통합은 이 검증에 포함하지 않았다.

### 복원과 롤백

저장소 루트의 POSIX 셸에서 기준 커밋을 새 사본으로 풀고 파일 모드와 README를 보존한다. 두 사본에서 독립적으로 빌드한 결과가 바이트 단위로 일치했다.

```sh
(
  set -eu
  work=$(mktemp -d)
  umask 022
  revision=4eca908c02735c57c9fc35a16366ed4e510fb1d9
  component=components/frontend/search_selection
  test "$(git rev-parse "$revision:$component/src")" = 0f132e78c8471f77f778f31ee2494fce8409f850
  git -c tar.umask=0022 archive "$revision:$component" > "$work/source.tar"
  mkdir "$work/source"
  tar -xf "$work/source.tar" -C "$work/source"
  cd "$work/source"
  npm pack --offline --ignore-scripts --pack-destination "$work"
  cd "$work"
  archive=shared-components-search-selection-0.1.0.tgz
  printf '%s  %s\n' 42eae07738abd34a200a50f5effa33d85ad2baf9673ccf9f8d33621b871166d5 "$archive" | sha256sum -c -
  tar -xzf "$archive"
  diff -r source/src package/src
  cmp source/README.md package/README.md
  printf '%s\n' "$work"
)
```

복원할 때는 확인한 tarball 또는 원본 src 전체에 호스트 패치를 다시 적용한다. 도입을 되돌릴 때는 도입 전 소비자 커밋과 잠금을 함께 복원한다. 두 경우 모두 `npm ci --ignore-scripts --strict-peer-deps`로 설치하고 타입·번들·브라우저 검증을 반복한다.
