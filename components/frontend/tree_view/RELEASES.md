# Tree View 배포 이력

## tree_view 0.1.0 · 2026-12-13

최초 배포 기준은 `shy020501/shared-components`의 `ea1cf8ba08b6c914dd8bd74db998a85fef4adcab`이며 원본 경로는 `components/frontend/tree_view`다. Git에 보관한 기준본을 재빌드한다. 외부 레지스트리에는 발행하지 않았다.

| 대상 | 값 |
| --- | --- |
| 소스 복사 기본 방식 | `src/` 전체, Git tree `30a2e1cd7f2a6d04792522e408ddeb4465011cad` |
| npm | `@shared-components/tree-view` · `shared-components-tree-view-0.1.0.tgz` |
| tgz SHA-256 | `712967b00e6dbc31982a99b34c775aaa6f2fb243d339dc84a2687827c12acf03` |
| 빌드 입력 | 기준 커밋의 package.json과 package-lock.json v3, 잠금 SHA-256 `73ca655a10bed7080f32eb7be92878622cc779e5feb841a5e06e6bc631237625` |
| 환경 | Ubuntu 22.04.5 x86-64, Node.js 24.23.0, npm 11.21.3, CPython 3.13.18 |
| 검증 | React·React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0, Chrome 158.0.8127.107 |

[TreeView와 TreeViewProps](README.md#공개-계약)를 제공한다. 기본은 단일 선택과 이름 부분 검색이다. 펼침과 선택은 호스트가 확정한다. 중복 ID·순환 등 데이터 오류 시 조작을 막고 유효한 입력에서 복구한다. 구성 오류는 TypeError다. Node.js 24 이상과 웹 브라우저를 대상으로 한다. React와 React DOM 각각 `^19.0.0`인 한 쌍 이외의 런타임 의존성은 없다. 이전 버전에서의 이행은 없다.

배포 전 검토에서 선택 속성 `messages`로 빈 트리·검색 결과 없음·오류 안내를 번역할 수 있게 했다. 생략하면 한국어 기본값을 유지한다. 상태 영역을 처음부터 제공하며 트리와 설명을 연결한다. 최초 진입 전 선택 대상 갱신, 긴 트리의 실제 초점 행 표시와 Shadow DOM에서의 초점 복귀를 보완했다. 같은 행이 초점을 유지할 때는 갱신 전에 보였던 행이 가려지는 경우에만 스크롤을 보정한다.

[검증 절차](README.md#운영과-검증)에서 미등록 단일 ID 검사, 두 반입의 strict 타입 검사·번들·기본 예제, 소스 복사 Vitest 43건을 통과했다. 추가로 동일 검증기의 package 모드에 tests=True를 지정해 같은 시험을 실행했다. 원본과 외부 네트워크를 가린 별도 소비자에서 양쪽 모두 파일·카테고리 예제와 실제 조작 시험을 통과했다. 320px와 1280px에서 각 10개 상태의 표시 순서와 접근성 계층·이름·상태가 일치했다. 두 폭에서 기본·맞춤 행과 자식 80개로 페이지 및 200px 스크롤 영역의 Home·왼쪽 키·자식 삭제 후 실제 행 좌표, 첫 Tab과 Shadow DOM의 복귀를 검사했다. 휠 이동 후 세 번의 호스트 갱신에서 스크롤 위치를 보존하고 행의 순서를 뒤집고 복원할 때 초점 행이 보이는지 확인했다. 다른 OS·브라우저, 실제 보조기기·모바일, 모든 허용 버전, 대량 DOM 성능과 전체 카탈로그 조합은 이 결과에 포함하지 않는다.

### 복원과 롤백

저장소 루트에서 위 빌드 환경의 POSIX 셸로 실행한다. README도 패키지에 들어가므로 기준 커밋에서 가져온다. 두 번의 독립 빌드에서 같은 SHA-256을 확인했다.

```sh
(
  set -eu
  restore=$(mktemp -d)
  umask 022
  revision=ea1cf8ba08b6c914dd8bd74db998a85fef4adcab
  component=components/frontend/tree_view
  test "$(git rev-parse "$revision:$component/src")" = 30a2e1cd7f2a6d04792522e408ddeb4465011cad
  git archive "$revision:$component" > "$restore/source.tar"
  mkdir "$restore/source"
  tar -xf "$restore/source.tar" -C "$restore/source"
  cd "$restore/source"
  npm pack --offline --ignore-scripts --pack-destination "$restore"
  cd "$restore"
  archive=shared-components-tree-view-0.1.0.tgz
  printf '%s  %s\n' 712967b00e6dbc31982a99b34c775aaa6f2fb243d339dc84a2687827c12acf03 "$archive" | sha256sum -c -
  tar -xzf "$archive"
  diff -r source/src package/src
  printf '%s\n' "$restore"
)
```

소스 방식은 복원한 src 전체와 호스트가 보관한 패치를 적용한다. 패키지 방식은 대조한 tgz를 원래 위치에 복원한다. 양쪽 모두 당시 호스트의 코드와 잠금을 복구하고 `npm ci --ignore-scripts --strict-peer-deps`와 브라우저 시험을 반복한다. 최초 도입을 취소할 때는 도입 전 호스트 커밋과 잠금으로 되돌린다.
