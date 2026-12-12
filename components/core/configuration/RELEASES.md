# Configuration Manager 배포 이력

## 0.1.0 · 2026-12-12

- 출처는 `shy020501/shared-components`의 `components/core/configuration`이다. 기준 소스 커밋은 `7bcf79257df8967c5cea0822a8b766f08058bb6f`다. 로컬 기준본이며 외부 패키지 레지스트리에 발행하지 않았다.
- 최초 공개 API는 `shared_configuration.load_settings`와 `shared_configuration.ConfigurationError`다. Python 3.10 이상, Pydantic 2.12 이상 3 미만, Python 3.10의 Tomli 2 계열을 사용한다. 다른 Component에 의존하지 않는다.
- 소스 복사 대상은 `src/shared_configuration`이며 Git tree ID는 `d15a50dcfd1c4e539a293d772c275f97be0a1cd2`다.
- 기준 wheel은 `shared_components_configuration-0.1.0-py3-none-any.whl`이다. SHA-256은 `faec0faf7d9cbbe86acc04f33fa46af933ef8ca73657a0c743182220176c696f`다.
- 기준 커밋의 잠금 파일을 사용해 Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0에서 빌드했다. [재현 절차](../../../docs/usage/INTEGRATION_GUIDE.md)를 따른다.

이후 문서 경로와 운영 안내가 바뀌었다. 위 해시는 지정한 커밋의 산출물에만 적용한다. README는 wheel의 배포 메타데이터에도 들어가므로 새 작업 트리에서 같은 런타임 코드를 빌드해도 파일 해시가 달라질 수 있다.
