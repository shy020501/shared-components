# Drag & Drop 배포 이력

## drag_drop 0.1.0 · 2026-12-13

`shy020501/shared-components`의 `40060bdc2fac861fc876145166c2996d305be702`, 경로 `components/frontend/drag_drop`이 최초 로컬 배포 기준이다. 외부 레지스트리에 발행하지 않았다.

| 대상 | 식별 정보 |
| --- | --- |
| 기본 소스 복사 | `src/` 전체, Git tree `3b152c02aa7cf35d0a284fd5cd58228729184928` |
| npm | `@shared-components/drag-drop`, `shared-components-drag-drop-0.1.0.tgz` |
| tarball SHA-256 | `fdc7b2c0651f7c995dcaffbaefe58fa7b2042fe878fbc1a2bd06854b1571d7b6` |
| 빌드 | Ubuntu 22.04.5 x86-64, Node.js 24.23.0, npm 11.21.3, 기준 커밋의 package.json과 package-lock.json v3 |
| 잠금 SHA-256 | `c8b21d14abc734a1c7665ef6ca2d77300cdf3be2fde15864098568bc12d30c6c` |
| 검증 | CPython 3.13.18, React와 React DOM 19.3.1, TS 6.0.3, esbuild 0.28.2, Vitest 5.1.2, Playwright Core 1.66.0, Chrome 158.0.8127.107 |

[공개 계약](component.yaml)의 DragDrop, DragDropProps, Move, Position을 추가했다. [목록](examples/basic.tsx)과 [카드 보드](examples/board.tsx)는 호스트가 원본 항목을 제거한 뒤 제안 위치에 삽입한다. React와 DOM 각각 `^19.0.0`과 `@dnd-kit/react` 0.5.4가 필요하다. 다른 Shared Component 의존성이나 기존 버전에서 이행할 작업은 없다.

[검증 절차](README.md#검증과-복원)로 선택 ID의 명세, 두 반입의 strict 타입·번들·브라우저와 Vitest 28건을 확인했다. 별도 격리 호스트에서 두 반입 모두 [실제 조작](tests/browser.mjs)을 실행했다. 320px와 1280px에서 기본·맞춤 화면의 세 입력, 이동·취소·초점과 접근성 트리, 정책·교체·해제 경합을 검사했다. 두 사본에서 패키지 해시와 소스가 일치했다. React와 DOM을 외부로 둔 esbuild ESM 최소화 번들에 gzip -n을 적용해 JS 43,520 B와 CSS 576 B를 측정했다. 호스트 코드와 React는 별도다. 실제 모바일 기기와 보조기기, 다른 OS·브라우저와 모든 허용 버전은 검증하지 않았다.

창 크기 변경과 핸들 이탈 시 이동을 취소하고, 다른 입력란의 초점과 공백 입력을 보존한다. 키보드 시작 전 초점이 바뀌면 세션을 열지 않는다. 마지막 후보 통지에서 허용·거부가 바뀌거나 허용이 다시 철회되면 최신 정책으로 결정한다. 동기적인 데이터 교체도 다시 확인한다. 실제 대상 강조, 조합 입력, 인접 인스턴스와 open ShadowRoot, 선택 `messages`의 동적 안내와 슬롯 스타일을 두 반입에서 검증했다. 한국어 기본값과 필수 입력은 유지된다.

### 복원

저장소 루트의 POSIX 셸에서 위 버전으로 실행한다. 원본 README도 패키지에 포함된다.

```sh
(
  set -eu
  restore=$(mktemp -d)
  umask 022
  revision=40060bdc2fac861fc876145166c2996d305be702
  component=components/frontend/drag_drop
  test "$(git rev-parse "$revision:$component/src")" = 3b152c02aa7cf35d0a284fd5cd58228729184928
  git -c tar.umask=0022 archive "$revision" "$component" > "$restore/source.tar"
  tar -xf "$restore/source.tar" -C "$restore"
  cd "$restore/$component"
  npm pack --offline --ignore-scripts --pack-destination "$restore"
  cd "$restore"
  archive=shared-components-drag-drop-0.1.0.tgz
  printf '%s  %s\n' fdc7b2c0651f7c995dcaffbaefe58fa7b2042fe878fbc1a2bd06854b1571d7b6 "$archive" | sha256sum -c -
  tar -xzf "$archive"
  diff -r "$component/src" package/src
  printf '%s\n' "$restore"
)
```

호스트는 당시 잠금과 검증한 tarball 또는 복사한 src 전체를 함께 복원한다. 소스 수정분이 있으면 보관한 패치를 적용한다. 설치와 브라우저 시험 후 전환한다. 호스트가 이미 저장한 순서와 권한 데이터는 별도 복구가 필요하다.
