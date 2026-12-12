# Storage Manager 배포 이력

## storage 0.1.0 · 2026-12-12

최초 배포 기준은 `shy020501/shared-components`의 커밋 `9e134ee4949b82366e1d3eb498da6c5d499e45d7`, 경로 `components/core/storage`다. Git 이력에서 재빌드하는 로컬 기준본이며 외부 레지스트리에 발행하지 않았다.

- 소스 복사 대상은 `src/shared_storage` 전체다. Git tree ID는 `58dc29c1380420d942ad3b2be915f9eb4184f48b`다.
- wheel은 `shared_components_storage-0.1.0-py3-none-any.whl`이며 SHA-256은 `398591f7ec6591651ef1c75ff78eeb73d2baadbd66fd0abef03b7345f0738dc8`이다.
- Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0에서 기준 커밋의 `requirements-dev.txt` 도구 버전으로 두 번 빌드해 바이트 일치를 확인했다. 인수한 wheel과 체크섬, 소스 패치, 런타임 잠금은 소비자가 별도로 보관한다.

[공개 계약](README.md#공개-계약)은 `Storage`, `LocalStorage`, `ObjectStat`과 7개 메서드다. 쓰기는 기본적으로 기존 파일과 충돌하면 `FileExistsError`를 낸다. 덮어쓰기는 명시적으로 켠다. Python 3.10 이상과 POSIX 로컬 파일 시스템이 필요하며 외부 패키지나 다른 Component에 의존하지 않는다. 첫 버전으로 이전 버전에서의 마이그레이션은 없다.

### 복원과 롤백

저장소 루트에서 아래 명령을 실행한다. 빌드 도구는 기준 환경과 맞춘다. 해시가 다르면 설치를 중지한다.

```sh
set -e
rev=9e134ee4949b82366e1d3eb498da6c5d499e45d7
path=components/core/storage
test "$(git rev-parse "$rev:$path/src/shared_storage")" = 58dc29c1380420d942ad3b2be915f9eb4184f48b
work=$(mktemp -d)
mkdir "$work/source"
git archive "$rev:$path" | tar -xf - -C "$work/source"
git show "$rev:requirements-dev.txt" > "$work/constraints.txt"
python3 -m venv "$work/builder"
"$work/builder/bin/python" -m pip install -c "$work/constraints.txt" build hatchling
"$work/builder/bin/python" -m build --wheel --no-isolation --outdir "$work" "$work/source"
(
  cd "$work"
  printf '%s  %s\n' 398591f7ec6591651ef1c75ff78eeb73d2baadbd66fd0abef03b7345f0738dc8 \
    shared_components_storage-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

이 버전으로 되돌릴 때는 쓰기를 멈추고 볼륨을 백업한다. 새 환경에 검증한 wheel을 오프라인 설치하거나 `$work/source/src/shared_storage`를 복사한다. 별도로 기록한 소비자 패치와 잠금을 복원하고 [실행 예제](examples/basic.py)와 호스트 시험을 거친 뒤 전환한다. 패키지 롤백은 삭제·교체한 데이터까지 복구하지 않는다. 필요하면 호환되는 볼륨 백업도 복원한다.
