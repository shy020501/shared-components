FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS base

FROM base AS install
COPY --chown=10001:10001 wheels /build/wheels
COPY runtime.lock SHA256SUMS /build/
USER 10001:10001
WORKDIR /build/wheels
RUN sha256sum -c ../SHA256SUMS && python -m venv /tmp/env && \
    /tmp/env/bin/python -m pip install --no-cache-dir --no-index --find-links . -r ../runtime.lock && \
    /tmp/env/bin/python -m pip --no-cache-dir check

FROM base
COPY --from=install /tmp/env /tmp/env
COPY --chown=10001:10001 empty /volume
WORKDIR /app
COPY runtime.lock api.py backend.py boundaries.py checks.py failures.py postgres.py streams.py exercise.py ./
USER 10001:10001
ENTRYPOINT ["/tmp/env/bin/python", "-B", "-u", "exercise.py"]
