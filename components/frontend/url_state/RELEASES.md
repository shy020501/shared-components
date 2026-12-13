# URL State 배포 이력

## url_state 0.1.0 · 2026-12-13

최초 배포 기준은 `shy020501/shared-components`의 `25389d2385185fd3e8754f32a975ea90dad9dce6`, 경로 `components/frontend/url_state`다. Git에서 복원하는 로컬 기준본이며 외부 레지스트리에 발행하지 않았다.

| 대상 | 식별 정보 |
| --- | --- |
| 기본 소스 복사 | `src/` 전체, Git tree `3be47d9b4a62962846ec0a13c87e6c4da7f8119a` |
| npm 패키지 | `@shared-components/url-state`, 파일 `shared-components-url-state-0.1.0.tgz` |
| SHA-256 | `7f9e7bc4eae7f2eadf4625399e7ddf562c99f69d8c93fbf7332748465b88105e` |
| 빌드 | Ubuntu 22.04.5 x86-64, Node.js 24.23.0, npm 11.21.3, 기준 커밋의 package.json과 package-lock.json v3 |
| 검증 | CPython 3.13.18, 저장소 루트와 Component의 npm 잠금, React·React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0, Chrome 158.0.8127.107 |

[공개 계약](component.yaml)은 키별 Hook, 코덱 4개와 사용자 코덱, DOM을 추가하지 않는 선택적 Provider와 동기 어댑터를 제공한다. SSR과 읽기 실패는 기본값으로 표시한다. 기본 쓰기는 replace, 선택은 push이고 실패 시 false다. Node.js 24 이상과 React·React DOM 각각 `^19.0.0`인 호스트 한 쌍을 사용한다. 다른 직접 런타임 의존성과 이전 버전 이행 작업은 없다.

[검증 절차](README.md#검증)에 따라 소스와 tarball을 독립 호스트에 반입해 타입 검사, 번들, 기본·확장 예제, Vitest 46건과 320px·1280px 브라우저 시험을 확인했다. 동시 변경, 공유 주소 복원, 이력과 구독 회수를 포함한다. 사용자 검증기가 거부한 기본값은 구독 전에 TypeError로 처리한다. 같은 키와 저장소에서 지연된 쓰기는 마지막으로 반영된 코덱과 기본값을 따른다. 어댑터 해제 중 동기 예외가 발생해도 이전 알림은 무효이며 진단 원문을 전달하지 않는다. 호스트는 어댑터의 외부 자원을 회수한다. 다른 OS·브라우저와 모든 허용 버전 조합, 실제 모바일 단말·보조기기는 검증하지 않았다. 비동기 라우터와 서명 URL 원문 보존은 지원하지 않는다.

### 복원과 롤백

저장소 루트에서 같은 도구로 실행한다. npm tarball에는 README도 포함되므로 기준 커밋의 전체 Component를 사용한다.

```sh
(
  set -eu
  umask 022
  revision=25389d2385185fd3e8754f32a975ea90dad9dce6
  component=components/frontend/url_state
  test "$(git rev-parse "$revision:$component/src")" = 3be47d9b4a62962846ec0a13c87e6c4da7f8119a
  restore=$(mktemp -d)
  git -c tar.umask=0022 archive "$revision:$component" > "$restore/source.tar"
  tar -xf "$restore/source.tar" -C "$restore"
  cd "$restore"
  npm pack --offline --ignore-scripts
  echo '7f9e7bc4eae7f2eadf4625399e7ddf562c99f69d8c93fbf7332748465b88105e  shared-components-url-state-0.1.0.tgz' | sha256sum -c -
  pwd
)
```

출력된 디렉터리에서 검증한 tarball 또는 `src/` 전체를 [반입](README.md#반입)한다. 패키지나 소스를 교체할 때는 호스트의 잠금과 로컬 패치도 함께 복원한다. 도입을 취소하려면 이전 호스트 코드와 잠금으로 되돌린다. 기존 브라우저 이력과 공유한 링크는 남으므로 호스트가 이전 쿼리와의 호환성을 확인한다.
