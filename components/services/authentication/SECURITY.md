# 인증 의존성 검토 · 2026-12-12

- [FastAPI Users](https://github.com/fastapi-users/fastapi-users#readme)는 기능 개발을 종료하고 보안 수정과 의존성 관리를 계속하는 유지보수 모드다. [OAuth 로그인 CSRF 공지](https://github.com/fastapi-users/fastapi-users/security/advisories/GHSA-5j53-63w8-8625)의 수정판은 15.0.2 이상이다. OAuth는 탑재하지 않는다. [15.0.5](https://pypi.org/project/fastapi-users/15.0.5/)의 [DatabaseStrategy](https://github.com/fastapi-users/fastapi-users/blob/v15.0.5/fastapi_users/authentication/strategy/db/strategy.py)가 난수 생성과 write_token, read_token, destroy_token을 제공한다. SQLAlchemy 어댑터가 같은 트랜잭션에 발급·회수와 추가 만료 조건을 적용한다. CookieTransport가 쿠키를 설정·삭제한다.
- [FastAPI의 요청 매개변수 처리 공지](https://github.com/fastapi/fastapi/security/advisories/GHSA-f56c-v883-vx8r)와 [수정 이력](https://github.com/fastapi/fastapi/releases/tag/0.163.2)을 확인했다. [수정판 0.163.2](https://pypi.org/project/fastapi/0.163.2/)가 Python 3.11 이상을 요구하므로 3.10 지원은 제외했다. [Starlette 보안 공지](https://github.com/Kludex/starlette/security/advisories)의 경로·폼 처리 수정판 1.3.1 이후를 사용한다. JSON만 처리한다.
- [FastAPI CSRF Protect 1.0.7](https://pypi.org/project/fastapi-csrf-protect/1.0.7/)의 generate_csrf_tokens와 validate_csrf를 사용한다. 서명본은 서버 세션에 보관하고 검증 시에만 라이브러리의 쿠키 입력으로 제공한다. 브라우저가 보낸 서명본은 받지 않는다. [공개 공지](https://github.com/aekasitt/fastapi-csrf-protect/security/advisories)는 조회 시 없었다. 장기 지원 기간이 명시되지 않아 버전을 고정했다. 업데이트 전 전역 설정 격리, 다른 세션·재발급 전 토큰 거부를 재검증한다.
- [pwdlib 0.3.0](https://pypi.org/project/pwdlib/0.3.0/)과 [argon2-cffi 25.1.0](https://argon2-cffi.readthedocs.io/en/stable/howto.html)의 Argon2id, 자동 salt와 verify_and_update를 사용한다. [비밀번호 저장 권고](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)에 따라 메모리 65536 KiB, 반복 3, 병렬도 2로 설정했다. 호스트는 실제 동시 요청 수에서 비용을 측정하고 워커 수와 요청 제한을 조절한다.
- [SQLAlchemy 2.0 asyncio](https://docs.sqlalchemy.org/en/20/orm/extensions/asyncio.html)의 세션 팩토리를 주입한다. 공유 제한 저장소는 호스트가 제공한다. [로그인 제한](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [세션 수명](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [동일 출처와 CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)를 별도로 검사한다.

호스트는 배포 전 런타임과 전이 의존성을 잠그고 각 프로젝트 공지를 재확인한다. 보안 지원 중단 또는 미해결 취약점이 있으면 배포를 보류하고 수정판 또는 대체 라이브러리를 검증한다.

## 계정과 트랜잭션 경계

- [email-validator의 ascii_domain](https://pypi.org/project/email-validator/2.3.0/#return-value)으로 IDNA 도메인을 보존한다. [유니코드 매핑 차이](https://unicode.org/reports/tr46/#Deviations)로 인한 충돌을 막기 위해 주소 전체에 casefold를 적용하지 않는다. 로컬 파트의 ASCII 소문자화 뒤 [NFC 정규화](https://docs.python.org/3/library/unicodedata.html#unicodedata.normalize)를 적용해 공개 이메일을 다시 입력해도 동일한 계정과 제한 키를 사용한다.
- [SQLite 드라이버의 기존 트랜잭션 모드](https://docs.sqlalchemy.org/en/20/dialects/sqlite.html#legacy-transaction-mode-with-the-sqlite3-driver)에서 첫 SAVEPOINT가 독립 커밋되지 않도록 가입에 중첩 트랜잭션을 쓰지 않는다.

## 브라우저와 작업 취소 경계

- [쿠키 포트 공유](https://www.rfc-editor.org/rfc/rfc6265.html#section-8.5)를 고려해 호스트 이름 단위로 신뢰 경계를 정한다.
- [쿠키 저장 규칙](https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis#section-5.7)에 따라 교차 사이트 최상위 탐색에서 기존 Strict 쿠키가 전송되지 않아도 새 쿠키가 저장될 수 있다. 사전 세션 발급 전에 [Sec-Fetch-Site](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site)와 Origin을 검사해 이 경로의 세션 교체를 막는다.
- [이미 실행 중인 작업](https://docs.python.org/3/library/concurrent.futures.html#concurrent.futures.Future.cancel)은 요청 취소로 중단되지 않는다. [asyncio.shield](https://docs.python.org/3/library/asyncio-task.html#shielding-from-cancellation)로 해시 작업의 Future를 보호하고 완료 콜백이 실행 자리를 반환한다. 취소된 요청의 작업에서 발생한 예외도 회수한다.

## 검증한 환경

Ubuntu 22.04 x86-64, CPython 3.11.18에서 FastAPI 0.168.0, Starlette 1.10.0, FastAPI Users 15.0.5, FastAPI CSRF Protect 1.0.7, ItsDangerous 2.2.0, pwdlib 0.3.0, argon2-cffi 25.1.0, SQLAlchemy 2.0.59, greenlet 3.5.6, aiosqlite 0.22.1, email-validator 2.3.0, Pydantic 2.14.4를 사용했다. 이 환경에서 임의 비밀번호로 해시와 검증을 각각 5회 순차 실행한 중앙값은 113.09 ms와 90.35 ms였다. 운영 처리량 보장은 아니다.
