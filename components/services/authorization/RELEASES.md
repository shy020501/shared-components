# Authorization 배포 이력

## authorization 0.1.0 · 2026-12-13

최초 배포 기준은 `shy020501/shared-components`의 커밋 `77212e40e1e28e8f880be30d22dbc76cfe888a12`, 경로 `components/services/authorization`이다. Git에 보관하는 로컬 기준본이며 외부 레지스트리에 발행하지 않았다.

- Python 3.10 이상, 외부 런타임 패키지와 다른 Component 의존성 없음. 기존 버전에서 이행할 항목은 없다.
- [공개 계약](component.yaml)은 `shared_authorization.Authorizer`, `Authorizer.check`, `Policy`, 불변 `Decision`이다. 기본 거부이며 역할 부여와 모든 조건의 명시적 허용이 필요하다. 잘못된 구성은 `ValueError`, 판정 중 콜백의 일반 예외와 잘못된 반환은 거부로 처리한다.
- 일회성 반복자가 다른 목록 타입을 겸해도 거부한다. 구성 검사 중의 내부 예외를 공개 오류에 연결하지 않는다. 두 공개 생성자의 ValueError는 표준 traceback에서 호스트가 처리 중인 예외를 숨긴다. 동기 콜백이 반환한 호스트의 코루틴을 닫지 않는다.
- 기본 wheel은 `shared_components_authorization-0.1.0-py3-none-any.whl`이다. SHA-256은 `eec98a3f26dbfda93d653abc1787e134e29b5af0b458153544aed6dbbd389607`다.
- `src` Git tree는 `c8ccd5ad529e2b624b39e20f1730681774e2c69e`이고 복사 대상 `src/shared_authorization` 전체의 Git tree는 `5678ba6470d5adb0de2dbbdf60e4237614efa80d`다.

### 재현과 검증

Ubuntu 22.04.5 x86-64에서 기준 커밋의 `requirements-dev.txt`로 build 1.6.1, Hatchling 1.33.0, pytest 9.2.0을 사용했다. CPython 3.10.12와 3.13.18 각각에서 두 사본을 빌드해 네 wheel의 동일성을 확인했다. [저장소 복원 절차](../../../docs/usage/INTEGRATION_GUIDE.md#4-과거-버전-재현)에 위 커밋·경로와 해시를 사용한다. 빌드 명령은 해당 Component 사본에서 `python -m build --wheel --no-isolation`이다.

두 Python에서 각각 `validate_registry.py`, `verify_components.py`, `verify_portability.py`에 `--component authorization`을 지정해 검사했다. 별도 원본·네트워크 차단 호스트에서 wheel과 소스 방식별로 `pip check`, import 위치, 드라이버와 인증 패키지 없이 [기본](examples/basic.py)·[확장](examples/custom.py) 예제, 두 모델의 파일 쓰기를 확인했다. 부분 소모된 조건 목록과 잘못된 비동기 반환에서 보호 쓰기는 없었고 호스트가 예약한 작업은 완료됐다. 이어 각 호스트에 시험 도구만 추가해 128건씩 통과했다. 다른 OS·CPU, 전체 카탈로그 조합과 실제 인증 서비스 연동은 이 기록의 검증 범위 밖이다.

복원 시 wheel 해시 또는 소스 tree와 출처를 대조한다. 불일치하면 교체를 중단한다. 호스트 정책과 잠금도 함께 복원해 [예제와 권한표](README.md#검증과-복원)를 확인한다. 최초 도입을 되돌리려면 기존 접근 제어가 있는 호스트 배포본 전체로 복귀한다.
