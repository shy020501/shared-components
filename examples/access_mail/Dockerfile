FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS base

FROM base AS install
COPY wheels /wheels
COPY runtime.lock /
RUN mkdir /opt/env && chown 10001:10001 /opt/env
USER 10001:10001
RUN python -m venv /opt/env && \
    /opt/env/bin/python -m pip install --no-cache-dir --no-index --only-binary=:all: \
    --require-hashes --find-links=/wheels -r /runtime.lock && /opt/env/bin/python -m pip check

FROM base
COPY --from=install /opt/env /opt/env
WORKDIR /app
COPY components.txt requirements.txt runtime.lock admin.py exercise.py loopback.py verify.py ./
USER 10001:10001
ENTRYPOINT ["/opt/env/bin/python", "-B", "verify.py"]
