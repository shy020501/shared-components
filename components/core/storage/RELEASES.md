# Storage Manager 배포 이력

## storage 0.1.0 · 2026-12-12

최초 배포 기준은 `shy020501/shared-components`의 커밋 `133f73ee4f21e206ba29148d9800e671c7e6bff3`, 경로 `components/core/storage`다. 외부 레지스트리 발행 전 Git 이력에서 재빌드하는 로컬 기준본이다.

- 소스 복사 대상은 `src/shared_storage` 전체다. Git tree ID는 `2adee24179b85fd40be80514448a1bb01fd63578`다.
- wheel은 `shared_components_storage-0.1.0-py3-none-any.whl`이며 SHA-256은 `ae6fdffa40931cb02b40e9f53b0ab3d142c6b33529261b874dfc32da515a3e9a`이다.
- Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0에서 기준 커밋의 `requirements-dev.txt` 도구 버전으로 두 번 빌드해 바이트 일치를 확인했다. 인수한 wheel과 체크섬, 소스 패치, 런타임 잠금은 소비자가 별도로 보관한다.

[공개 계약](README.md#공개-계약)은 `Storage`, `LocalStorage`, `ObjectStat`과 7개 메서드다. 쓰기는 기본적으로 기존 파일과 충돌하면 `FileExistsError`를 낸다. 덮어쓰기는 명시적으로 켠다. Python 3.10 이상과 POSIX 로컬 파일 시스템이 필요하며 외부 패키지나 다른 Component에 의존하지 않는다. 첫 버전으로 이전 버전에서의 마이그레이션은 없다.

배포 전 검토에서 파일 접근 전 덮어쓰기 값 검사와 취소 시 자원 정리를 보완했다. 메인 스레드의 호출마다 네이티브 파일 작업 스레드 하나가 FD와 임시 파일을 관리한다. 호출자는 시작이 확인된 뒤 작업을 넘기며 공개와 삭제를 직접 수행한다. 파일 소유자가 오류로 정리를 시작하면 아직 실행하지 않은 공개 요청을 철회한다. 호스트의 신호 설정과 공개 시그니처 및 기본값을 유지한다.

메인 스레드에서는 표준 GIL 사용 CPython 3.10 이상과 스레드 생성 권한이 필요하다. 호출자는 파일 작업 응답과 네이티브 종료 상태를 각각 확인한다. 호스트의 `current_thread()` 호출이 만든 구버전 CPython 등록 항목에 대해서는 [스레드 동작](README.md#공개-시점과-경로-보호)을 참고한다. 런타임 요건을 충족하지 않는 메인 스레드 호출에는 파일 접근 전에 `NotImplementedError`가 발생한다. Linux x86-64의 CPython 3.10.12와 3.11.18에서 각각 182건, 3.12.16에서 187건, 3.13.18·3.14.10·3.15.2에서 각각 189건을 검증했다. 다른 POSIX 시스템 및 다른 런타임의 비메인 스레드 경로는 미검증이다.

파일 이름은 대소문자와 유니코드 정규화 형태를 구분해야 한다. 서로게이트나 파일 시스템 인코딩으로 왕복할 수 없는 키는 거부하며 기존 바이트 이름은 변경하지 않는다. 상대 입출력 경로는 호출 스레드가 작업 인계 전에 절대 경로로 고정한다. 이 시점까지 호스트가 작업 디렉터리를 유지한다.

이전 미발행 후보의 해시는 커밋 `0180b495df926ef9db7943f37e45a5291959a569`, `34a445e70ea9077e6dda0a7a1db8a66f7a389450`, `f2ef1c33cd54dc4e504b8ffb7f391449bd2688d6`, `58a754848f4e9d0fd157723b58894b1052669ca1`, `07887d30d463dc9b4dc7ef49dc9a1776b7fa44e9`, `c82ca002cc983544e2337c92ad8610b9046be5df`의 이력에 보존했다. 이 버전을 복원할 때는 위 기준 커밋과 아래 체크섬을 적용한다.

### 복원과 롤백

저장소 루트에서 아래 명령을 실행한다. 빌드 도구는 기준 환경과 맞춘다. 해시가 다르면 설치를 중지한다.

```sh
set -e
rev=133f73ee4f21e206ba29148d9800e671c7e6bff3
path=components/core/storage
test "$(git rev-parse "$rev:$path/src/shared_storage")" = 2adee24179b85fd40be80514448a1bb01fd63578
work=$(mktemp -d)
mkdir "$work/source"
git archive "$rev:$path" | tar -xf - -C "$work/source"
git show "$rev:requirements-dev.txt" > "$work/constraints.txt"
python3 -m venv "$work/builder"
"$work/builder/bin/python" -m pip install -c "$work/constraints.txt" build hatchling
"$work/builder/bin/python" -m build --wheel --no-isolation --outdir "$work" "$work/source"
(
  cd "$work"
  printf '%s  %s\n' ae6fdffa40931cb02b40e9f53b0ab3d142c6b33529261b874dfc32da515a3e9a \
    shared_components_storage-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

이 버전으로 되돌릴 때는 쓰기를 멈추고 볼륨을 백업한다. 새 환경에 검증한 wheel을 오프라인 설치하거나 `$work/source/src/shared_storage`를 복사한다. 별도로 기록한 소비자 패치와 잠금을 복원하고 [실행 예제](examples/basic.py)와 호스트 시험을 거친 뒤 전환한다. 패키지 롤백은 삭제·교체한 데이터까지 복구하지 않는다. 필요하면 호환되는 볼륨 백업도 복원한다.
