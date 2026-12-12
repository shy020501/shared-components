# Storage Manager 배포 이력

## storage 0.1.0 · 2026-12-12

최초 배포 기준은 `shy020501/shared-components`의 커밋 `cc358046292da63a7e4cb3620a18821ce4e3c13d`, 경로 `components/core/storage`다. 외부 레지스트리 발행 전 Git 이력에서 재빌드하는 로컬 기준본이다.

- 소스 복사 대상은 `src/shared_storage` 전체다. Git tree ID는 `7c00514e5eeadb2899dae85d869ee264d98d660b`다.
- wheel은 `shared_components_storage-0.1.0-py3-none-any.whl`이며 SHA-256은 `56be2bcbe9a19c91588833085414d5af0a0d8e046d7551415bd5c6a88c3c0ebc`이다.
- Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0에서 기준 커밋의 `requirements-dev.txt` 도구 버전으로 두 번 빌드해 바이트 일치를 확인했다. 인수한 wheel과 체크섬, 소스 패치, 런타임 잠금은 소비자가 별도로 보관한다.

[공개 계약](README.md#공개-계약)은 `Storage`, `LocalStorage`, `ObjectStat`과 7개 메서드다. 쓰기는 기본적으로 기존 파일과 충돌하면 `FileExistsError`를 낸다. 덮어쓰기는 명시적으로 켠다. Python 3.10 이상과 POSIX 로컬 파일 시스템이 필요하며 외부 패키지나 다른 Component에 의존하지 않는다. 첫 버전으로 이전 버전에서의 마이그레이션은 없다.

배포 전 검토에서 파일 접근 전 덮어쓰기 값 검사와 취소 시 자원 정리를 보완했다. 생성자와 메서드는 호출 스레드에서 동기 실행한다. 각 호출이 FD와 임시 이름을 관리하고 실제 공개나 삭제를 완료한 뒤 성공을 반환한다. 호스트가 비동기 실행과 스레드 수명을 관리한다. 공개 시그니처와 기본값을 유지한다.

감사 훅이 기존 항목의 열기나 삭제를 `FileNotFoundError`로 거부해도 `exists`와 `delete`는 실제 누락만 `False`로 보고한다. 삭제 실패 후 같은 이름이 재생성되면 원래 오류를 전달하고 다시 삭제하지 않는다.

정리 중 `KeyboardInterrupt` 재시도에 상한을 두었다. 임시 이름 제거가 계속 거부되면 다른 FD를 정리하고 정리 실패 예외의 `__notes__`에 잔류 가능성을 기록한다. 호스트가 읽기 전용 속성 등으로 고지 기록을 막으면 정리 예외의 `__cause__`에 안내를 담은 `RuntimeError`를 연결하고 기존 명시적 원인을 보존한다. 선행 작업 오류가 있으면 그 오류를 우선 전달하고 별도의 정리 오류는 `__cause__`로 연결한다. 중단으로 부분 파일을 공개하거나 해제된 FD 번호를 다시 닫지 않는다. 반복 중단으로 정리까지 끊기면 FD나 임시 이름이 남을 수 있다. [중단과 복구 절차](README.md#실패와-중단)를 따른다.

Linux x86-64의 CPython 3.10.12·3.11.18·3.12.16·3.13.18·3.14.10·3.15.2에서 각각 230건을 검증했다. 기존 214건에 중간 경로와 삭제의 감사 거부 6건, 공개 전후의 지속적인 정리 거부 8건(읽기 전용·잘못된 형식의 고지 4건 포함), 동시 삭제와 재생성 2건을 추가했다. 기존 `StopIteration` 9건과 정리 재시도 중 연속 SIGINT 6건, FD 획득·번호 재사용과 실제 한도 시험을 유지했다. 256 MiB 제한에서 64 MiB와 1 GiB 전송도 확인했다. 다른 POSIX 시스템 및 다른 Python 구현은 미검증이다.

파일 이름은 대소문자와 유니코드 정규화 형태를 구분해야 한다. 서로게이트나 파일 시스템 인코딩으로 왕복할 수 없는 키는 거부하며 기존 바이트 이름은 변경하지 않는다. 상대 입출력 경로는 호출 스레드가 파일을 열기 전에 절대 경로로 고정한다. 이 시점까지 호스트가 작업 디렉터리를 유지한다.

CPython 3.10.12와 3.13.18에서 네이티브 `open`이 성공한 직후 반환 정수의 할당 실패를 주입하면, 표준 `os.open` 자체가 `MemoryError`를 내며 FD 번호를 호출자에게 전달하지 않는다. 이 런타임 경계에서는 Storage의 FD 정리가 적용되지 않는다. 운영체제가 `EMFILE`을 반환하는 경로는 별도 시험에서 임시 파일 정리와 기존 데이터 보존을 확인했다.

이전 미발행 후보의 해시는 커밋 `0180b495df926ef9db7943f37e45a5291959a569`, `34a445e70ea9077e6dda0a7a1db8a66f7a389450`, `f2ef1c33cd54dc4e504b8ffb7f391449bd2688d6`, `58a754848f4e9d0fd157723b58894b1052669ca1`, `07887d30d463dc9b4dc7ef49dc9a1776b7fa44e9`, `c82ca002cc983544e2337c92ad8610b9046be5df`, `34603be76fa8eea9d24edba8edc17d5e8d52411f`, `9e114a093fb4086dcdc1934eaedeba03ddb32910`, `20bffabe073a6dc6a490acde2afe0b852c2ed1c3`, `b622674d5fdba994dab17ede9bd5111ae2e2f189`, `858adbec3b749faa99318e1c60f8e606d95971bb`의 이력에 보존했다. 이 버전을 복원할 때는 위 기준 커밋과 아래 체크섬을 적용한다.

### 복원과 롤백

저장소 루트에서 아래 명령을 실행한다. 빌드 도구는 기준 환경과 맞춘다. 해시가 다르면 설치를 중지한다.

```sh
set -e
rev=cc358046292da63a7e4cb3620a18821ce4e3c13d
path=components/core/storage
test "$(git rev-parse "$rev:$path/src/shared_storage")" = 7c00514e5eeadb2899dae85d869ee264d98d660b
work=$(mktemp -d)
mkdir "$work/source"
git archive "$rev:$path" | tar -xf - -C "$work/source"
git show "$rev:requirements-dev.txt" > "$work/constraints.txt"
python3 -m venv "$work/builder"
"$work/builder/bin/python" -m pip install -c "$work/constraints.txt" build hatchling
"$work/builder/bin/python" -m build --wheel --no-isolation --outdir "$work" "$work/source"
(
  cd "$work"
  printf '%s  %s\n' 56be2bcbe9a19c91588833085414d5af0a0d8e046d7551415bd5c6a88c3c0ebc \
    shared_components_storage-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

이 버전으로 되돌릴 때는 쓰기를 멈추고 볼륨을 백업한다. 새 환경에 검증한 wheel을 오프라인 설치하거나 `$work/source/src/shared_storage`를 복사한다. 별도로 기록한 소비자 패치와 잠금을 복원하고 [실행 예제](examples/basic.py)와 호스트 시험을 거친 뒤 전환한다. 패키지 롤백은 삭제·교체한 데이터까지 복구하지 않는다. 필요하면 호환되는 볼륨 백업도 복원한다.
