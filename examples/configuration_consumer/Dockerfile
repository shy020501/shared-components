FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS base

FROM base AS install
COPY requirements-docker.txt /tmp/constraints.txt
COPY *.whl /tmp/wheels/
RUN python -m venv /opt/venv
RUN /opt/venv/bin/python -m pip install --disable-pip-version-check --no-cache-dir --only-binary=:all: \
    -c /tmp/constraints.txt /tmp/wheels/*.whl

FROM base
COPY --from=install /opt/venv /opt/venv
WORKDIR /app
COPY --chmod=444 main.py report.toml ./
USER 10001:10001
RUN /opt/venv/bin/python -m pip check
ENTRYPOINT ["/opt/venv/bin/python", "-I", "-B", "/app/main.py"]
