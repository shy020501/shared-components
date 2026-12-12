# Storage Manager

호스트가 지정한 로컬 볼륨에 논리 키로 파일을 보관한다. 보고서나 첨부 파일을 복사하는 동안 독자에게 기존 완성본을 계속 제공하고, 쓰기가 끝난 뒤 새 파일을 한 번에 공개할 때 쓴다. 작은 값은 바이트로 읽고 쓸 수 있다.

## 지원 환경과 설치

Python 3.10 이상에서 표준 라이브러리만 사용한다. 별도 서비스, 프레임워크, 다른 Component, CPU별 드라이버나 설정용 환경변수가 필요 없다. 대소문자와 서로 다른 유니코드 정규화 형태를 구분하고 디렉터리 파일 디스크립터(FD), `O_DIRECTORY`, `O_NOFOLLOW`, 하드 링크와 원자적 이름 교체를 지원하는 POSIX 로컬 파일 시스템이 필요하다. 메인 스레드에서 호출할 때는 GIL을 사용하는 표준 CPython과 스레드 생성 권한이 필요하다. Linux x86-64에서 CPython 3.10~3.15를 검증했다. 메인 스레드에서는 자유 스레딩 빌드와 다른 Python 구현을 지원하지 않는다. 비메인 스레드에서 이들 런타임 및 다른 POSIX 환경은 미검증이다. Windows, S3와 네트워크 파일 시스템은 지원하지 않는다.

아래 명령은 이 디렉터리에서 실행한다. 두 방식은 각각 새 환경에서 사용한다.

**wheel 설치가 기본이다.** 새 소비자 디렉터리에 예제와 wheel만 가져간다.

```sh
host=$(mktemp -d)
python -m pip wheel --no-deps -w "$host" .
cp examples/basic.py "$host/"
python -m venv "$host/env"
"$host/env/bin/python" -m pip install --no-index "$host"/*.whl
"$host/env/bin/python" "$host/basic.py"
```

**소스 복사** 시에는 [src/shared_storage](src/shared_storage)의 Python 파일과 타입 표시 파일을 같은 이름의 패키지로 가져간다.

```sh
host=$(mktemp -d)
mkdir "$host/shared_storage"
cp src/shared_storage/*.py src/shared_storage/py.typed "$host/shared_storage/"
cp examples/basic.py "$host/"
python -m venv "$host/env"
"$host/env/bin/python" "$host/basic.py"
```

두 경우 모두 [실행 예제](examples/basic.py)는 임시 루트에 파일을 저장하고 다운로드한 뒤 `stored 5 bytes`를 출력한다.

## 최소 사용법

```python
from pathlib import Path
from tempfile import TemporaryDirectory
from shared_storage import LocalStorage, Storage

with TemporaryDirectory() as folder:
    store: Storage = LocalStorage(Path(folder) / "objects")
    store.put("notes/1", b"hello")
    assert store.get("notes/1") == b"hello"
    assert store.stat("notes/1").size_bytes == 5
```

## 공개 계약

[명세](component.yaml)의 세 타입을 `shared_storage`에서 import한다. `Storage`는 호스트가 구현체를 주입할 수 있는 동기 `Protocol`이다. `isinstance`는 메서드 존재만 확인한다. 호스트가 호출 스레드와 동시 요청 수를 정한다.

- `LocalStorage(root: Path)`는 루트가 없으면 부모와 함께 생성한다. 상대 루트는 생성 당시 작업 디렉터리를 기준으로 고정한다. 인스턴스는 루트 경로와 파일 시스템 식별 정보를 보관하며, 호출이 끝나면 모든 FD를 닫는다. 루트가 사라지거나 다른 장치·inode로 바뀌면 오류를 낸다.
- `ObjectStat(size_bytes: int, modified_at: datetime | None = None)`은 경로를 담지 않는 불변 값이다. 로컬 구현은 시간대가 있는 UTC 수정 시각을 제공한다.

| Storage와 LocalStorage의 메서드 | 결과와 부작용 |
| --- | --- |
| `put(key: str, data: bytes, *, overwrite: bool = False) -> None` | 전체 바이트를 저장한다. |
| `get(key: str) -> bytes` | 객체 전체를 메모리에 읽는다. |
| `put_file(key: str, source: Path, *, overwrite: bool = False) -> None` | 원본을 그대로 두고 1 MiB씩 복사한다. |
| `download_to(key: str, destination: Path, *, overwrite: bool = False) -> None` | 기존 부모 디렉터리에 1 MiB씩 복사한다. |
| `exists(key: str) -> bool` | 정상 키가 누락된 경우에만 False다. |
| `stat(key: str) -> ObjectStat` | 파일 크기와 수정 시각을 반환한다. |
| `delete(key: str) -> bool` | 객체를 삭제하면 True, 누락이면 False다. 빈 부모 디렉터리는 유지한다. |

- 키는 `reports/2026/result`처럼 슬래시로 구분한다. 절대 경로, 드라이브 경로, 빈 문자열·구간, `.`, `..`, 역슬래시, NUL, `.shared-storage-`로 시작하는 구간은 `ValueError`다. 다운로드 파일명에도 이 접두사를 쓸 수 없다. 객체와 디렉터리는 같은 이름을 공유할 수 없다.
- 서로게이트가 포함됐거나 파일 시스템 인코딩으로 변환 후 원래 문자열로 돌아오지 않는 키는 파일 접근 전에 `ValueError`로 거부한다. 키를 정규화하거나 기존 파일명을 바꾸지 않는다. 기존 바이트 이름 중 유효한 키로 표현할 수 없는 파일은 그대로 두며 호스트가 별도로 관리한다.
- `get`, `stat`, `download_to`의 객체 누락, 원본 또는 다운로드 부모 누락은 `FileNotFoundError`다. 기존 일반 파일과 충돌하면 `FileExistsError`다. `overwrite=True`로만 교체한다. 쓰기 메서드는 파일 접근 전에 덮어쓰기 값이 bool인지 확인한다. 잘못된 값이나 바이트가 아닌 데이터는 `TypeError`다.
- 접근 거부는 `PermissionError`, 디렉터리·특수 파일·링크·디스크 오류는 `OSError` 계열로 전달한다. OS 오류에는 파일명이 포함될 수 있으므로 민감한 키와 경로를 로그에 노출하지 않는다.

## 공개 시점과 경로 보호

루트, 키, 업로드 원본, 다운로드 대상 모두 경로 구간을 하나씩 링크 비추적 모드로 연다. 이후 작업은 열린 부모 FD를 기준으로 진행한다. 기존 심볼릭 링크를 거부한다. 검사 직후 부모가 링크로 교체돼도 이미 연 디렉터리에서 작업한다. 최종 검사와 교체·삭제 시스템 호출 사이에 링크가 생기면 링크 항목 자체가 교체·삭제될 수 있다. 링크가 가리키는 파일에는 접근하지 않는다.

쓰기 세 메서드는 대상과 같은 디렉터리에 고유 임시 파일을 만들고 쓰기·`fsync`·닫기를 마친다. 기본 저장은 하드 링크 생성에 성공한 한 요청만 공개한다. 덮어쓰기는 원자적 교체로 마지막에 공개한 완성본이 남는다. 이미 연 독자는 이전 파일을 끝까지 읽을 수 있다. 새 파일과 디렉터리의 생성 모드는 각각 `0600`, `0700`이며 호스트의 umask가 적용된다. 교체된 파일의 기존 권한과 소유자를 복사하지 않는다.

메인 스레드에서 호출하면 생성자를 포함해 호출당 네이티브 파일 작업 스레드 하나를 사용한다. 파일 작업 스레드는 호출자가 시작 성공을 확인하고 작업을 넘긴 뒤 FD 열기, 복사, 닫기와 임시 파일 정리를 맡는다. 다른 스레드에서 호출하면 해당 스레드에서 동기 실행한다. 호출 범위 안에서만 스레드를 사용하며 호스트의 신호 설정을 유지한다.

네이티브 시작 호출은 반환값을 미리 확보한 슬롯에 기록한다. 생성 전 취소나 시작 오류는 파일 접근 없이 전달된다. 생성이 확인된 뒤 취소되면 작업 스레드의 진입이 지연되는 경우에도 정리를 기다린다. 대기 중에는 CPython 3.10~3.12의 스레드 상태 센티널 또는 3.13 이후의 조인 핸들로 작업 응답과 별개로 종료를 확인한다. 센티널 초기화가 실패하면 작업을 시작하기 전에 Linux의 고정된 스레드 항목 또는 CPython의 상태 스냅샷으로 정리 완료를 확인한 뒤 원래 예외를 전달한다. 메인 스레드에서 런타임 요건을 충족하지 않으면 파일을 열기 전에 `NotImplementedError`가 발생한다.

CPython 3.10~3.12에서 파일 스레드의 호스트 감사·추적 훅이나 로깅 코드가 `threading.current_thread()`를 부르면 CPython이 만든 `DummyThread` 항목이 실제 종료 후에도 `threading.enumerate()`에 남을 수 있다. 호스트 코드가 스레드 식별자만 필요하면 `threading.get_ident()` 또는 `threading.get_native_id()`를 사용할 수 있다.

최종 링크 생성·교체·객체 삭제는 호출 스레드에서만 수행한다. 메인 스레드가 공개 전에 SIGINT로 `KeyboardInterrupt`를 받으면 공개를 건너뛰고 보조 스레드의 정리와 종료를 기다린 다음 예외를 전달한다. 복사 중에는 청크 사이에서 취소를 확인하므로 진행 중인 시스템 호출이 끝날 때까지 지연될 수 있다. 호스트가 별도 스레드에 맡긴 작업은 메인 스레드의 중단만으로 취소되지 않는다.

공개가 필요한 호출은 호출 스레드가 링크 생성·교체·삭제를 완료한 뒤 성공을 반환한다. 공개 전에 복사·동기화가 실패하거나 쓰기가 취소되면 임시 파일을 지우고 기존 파일을 유지한다. 새로 만든 부모 디렉터리는 남을 수 있다. 공개 후 임시 이름 제거 실패나 응답 유실 시에는 이미 저장됐을 수 있으므로 재시도 전에 실제 내용과 소유권을 확인한다. 파일 단위 원자성을 제공한다. 전원 장애 시 디렉터리 내구성, 여러 키 또는 DB와의 일괄 확정, 자동 재시도는 호스트가 관리한다.

## 컨테이너와 복구

이미지 빌드 중 wheel을 설치한다. 실행 시 호스트가 non-root 계정 전용 영속 볼륨을 마운트하고 경로를 주입한다. 생성 전에 마운트를 확인해야 한다. 컨테이너 쓰기 레이어에 둔 파일은 교체 시 소실될 수 있다. 원본 읽기, 상위 디렉터리 탐색, 대상 디렉터리 생성·쓰기·삭제 권한과 새 파일 전체를 담을 공간이 필요하다. `O_PATH`가 없는 환경에서는 디렉터리를 `O_RDONLY`로 열기 때문에 루트와 입출력 경로의 모든 상위 디렉터리에 읽기 권한도 필요하다.

호스트가 신뢰하는 일반 파일 경로만 입출력에 사용한다. 상대 입출력 경로는 호출 스레드에서 보조 스레드로 넘기기 전 작업 디렉터리를 기준으로 절대 경로로 고정한다. 심볼릭 링크는 해석하지 않는다. 경로를 고정한 뒤 다른 스레드가 작업 디렉터리를 바꿔도 원래 위치를 사용한다. 호스트는 경로를 고정하는 순간까지 작업 디렉터리를 유지해야 한다. 동시에 변경할 수 있다면 처음부터 절대 경로를 주입한다. 외부 입력을 그대로 경로로 넘기지 않는다. 전송 중 원본 수정, 외부 사용자의 디렉터리 이동·하드 링크 삽입·마운트 변경·임시 이름 조작을 허용하지 않는다. 전용 루트와 입출력 폴더를 분리한다.

강제 종료 시 루트 하위 또는 다운로드 부모에 `.shared-storage-<소문자 16진수 32자리>.tmp`가 남을 수 있다. **해당 볼륨을 쓰는 모든 프로세스를 중지하고 종료를 확인한 뒤** 호스트가 전용 경로에서 이 패턴과 일치하는 소유 파일만 링크를 따라가지 않고 제거한다. 수정 시각만으로 활성 쓰기를 판별하지 않는다. 공개한 이름은 남겨 둔다.

## 검증과 업데이트

이 디렉터리에서 non-root 계정과 새 가상환경을 사용한다.

```sh
python -m pip install . -r tests/requirements.txt
python -m pytest -q tests
python examples/basic.py
```

[공통 계약](tests/test_contract.py)은 메모리 대역과 임시 볼륨에서 실행한다. [경로 시험](tests/test_paths.py) 중 키 오류, 예약된 다운로드 이름과 입출력 심볼릭 링크 거부는 두 구현에 공통으로 적용한다. 로컬 구현에는 [경로·권한·링크 교체](tests/test_paths.py)와 [동시 공개·중단·디스크 오류](tests/test_atomic.py) 시험을 적용한다. [SIGINT 시험](tests/interrupt_probe.py)은 별도 프로세스에서 유휴 스레드 유무에 따라 FD 할당 직전·직후와 닫기 직전, 보조 스레드 시작 중, 공개 전후 및 정리 중의 동작을 검증한다. [스레드 시작 시험](tests/start_probe.py)은 별도 프로세스에서 생성 전후, 1.25초 진입 지연, 연속 SIGINT, 감사·추적·모니터링 훅 거부, 센티널 오류와 작업 응답 전 종료를 검증한다. 테스트 도구는 런타임에 필요 없다.

별도 부하 시험은 Linux Docker Engine, Compose, cgroup v2의 `memory.peak`, 기본 이미지 공급원과 4 GiB 이상 여유 공간이 필요하다.

```sh
python -m pip install 'build>=1.2,<2' 'hatchling>=1.26,<2'
sh tests/verify_docker.sh
```

[컨테이너 시험](tests/transfer.py)은 전용 볼륨을 새 컨테이너에서 다시 열어 중단 복구를 확인한다. 256 MiB 제한에서 64 MiB와 1 GiB를 각각 생성·업로드·다운로드하고 중간 취소를 주입한다. 크기·SHA-256·청크·최대 RSS·컨테이너 메모리를 출력한다. 해시 일치, 최대 RSS 64 MiB 미만, OOM 없음, 임시 파일 정리가 성공 조건이다. 컨테이너 사용량에는 페이지 캐시도 포함된다. 시험이 실패하면 원래 종료 코드를 보존하며 정리 실패를 별도로 출력한다. 시험이 성공해도 정리가 실패하면 0이 아닌 코드로 종료한다.

[배포 이력](RELEASES.md)의 기준 커밋과 해시를 보존한다. 업데이트 시 공개 계약과 파일 형식을 비교하고 별도 볼륨의 복사본으로 복원과 호스트 동작을 먼저 확인한다.
