# Data Table 배포 이력

## data_table 0.1.0 · 2026-12-12

최초 배포 기준은 `shy020501/shared-components`의 `f983065ce77c711dacd487e11516675d1aac0d79`, 경로는 `components/frontend/data_table`이다. 로컬 기준본이며 외부 레지스트리에 발행하지 않았다.

| 대상 | 식별 정보 |
| --- | --- |
| 기본 소스 복사 | `src/` 전체, Git tree ID `3a167d533f9f7db7b7f1edb0e416973b1c5592f1` |
| npm 패키지 | `@shared-components/data-table`, 파일 `shared-components-data-table-0.1.0.tgz` |
| SHA-256 | `9b5612c4b98fafb0da0fe95edcc5b123dbd1ac9ca5532058c944cec1275ec9e5` |
| 빌드 | Ubuntu 22.04 x86-64, Node.js 24.23.0, npm 11.21.3, 기준 커밋의 package.json과 package-lock.json v3 |
| 검증 | Python 3.13.18, React와 React DOM 19.3.1, TypeScript 6.0.3, Chrome 158.0.8127.107. 별도 Linux amd64 소비자 이미지에서는 Node.js 24.24.0과 npm 11.21.3으로 번들링하고 UID/GID 10001로 정적 파일을 제공했다. |

[공개 계약](README.md#공개-계약)은 `DataTable<T>`, `DataTableProps<T>`, `DataTableColumn<T>`, `DataTableValue`다. 기본 10행, 검색어와 필터 없음, 입력 순서로 시작한다. 페이지 크기 위반은 RangeError, 열·ID·숫자 값 위반은 TypeError이며 콜백 예외는 전파한다. React Web 전용으로 Node.js 24 이상, 호스트의 React와 React DOM 각각 `^19.0.0`이 필요하다. 다른 Component 의존성과 이전 버전에서의 이행 단계는 없다.

배포 전 검토에서 CSS 선언 범위를 표의 스타일 파일로 한정하고 검색과 기본 필터의 유니코드 대소문자 처리를 보완했다. 검토 전 임시 빌드는 배포하지 않았다. 기존 소스 사본을 시험 중이라면 이전 `assets.d.ts`가 남지 않도록 새 디렉터리에 전체 `src`를 다시 복사한다.

### 복원과 롤백

Git에 보관한 기준 소스에서 다음과 같이 복원한다. 저장소 루트의 POSIX 셸에서 같은 버전의 Node와 npm으로 실행한다. 패키지에는 README도 포함되므로 문서 변경 후 재빌드한 파일은 별도로 관리한다.

```sh
set -e
revision=f983065ce77c711dacd487e11516675d1aac0d79
component=components/frontend/data_table
test "$(git rev-parse "$revision:$component/src")" = 3a167d533f9f7db7b7f1edb0e416973b1c5592f1
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:$component" | tar -xf - -C "$restore/source"
(
  cd "$restore/source"
  npm pack --offline --ignore-scripts --pack-destination "$restore"
  cd "$restore"
  printf '%s  %s\n' 9b5612c4b98fafb0da0fe95edcc5b123dbd1ac9ca5532058c944cec1275ec9e5 \
    shared-components-data-table-0.1.0.tgz | sha256sum -c -
  tar -tzf shared-components-data-table-0.1.0.tgz
)
```

해시가 다르면 반입을 중단하고 커밋, 빌드 환경과 파일 목록을 대조한다. 배포할 때는 검증된 tarball과 체크섬 또는 소스 사본과 로컬 패치를 소비자 버전 기록과 함께 보관한다. 0.1.0으로 되돌릴 때는 새 환경에서 위 `$restore/source/src`로 복사본을 교체하거나 검증한 tarball을 호스트 잠금에 기록된 위치에 복원한다. 이때 호스트 코드, 잠금 파일과 번들 설정도 함께 되돌린 뒤 `npm ci --ignore-scripts --strict-peer-deps`, 타입 검사, 사용자 이벤트 시험과 브라우저 예제를 다시 실행한다. 0.1.0 도입 자체를 취소하려면 도입 전 호스트 빌드로 되돌린다. 영속 데이터 이행은 없다.
