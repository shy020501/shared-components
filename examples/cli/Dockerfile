FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS base

FROM base AS install
COPY --chown=10001:10001 wheels/ /build/
COPY components.lock runtime.lock /build/
USER 10001:10001
WORKDIR /build
RUN python -m venv /build/venv && \
    venv/bin/python -m pip install --no-index --no-cache-dir --find-links=. \
      --only-binary=:all: --require-hashes -r components.lock -r runtime.lock && \
    venv/bin/python -m pip --no-cache-dir check

FROM base
COPY --from=install /build/venv /build/venv
WORKDIR /app
COPY --chmod=444 main.py verify.py verify_stream.py ./
USER 10001:10001
ENTRYPOINT ["/build/venv/bin/python", "-I", "-B"]
CMD ["main.py"]
