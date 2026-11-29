FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1

WORKDIR /srv
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY loadgen_core.py loadgen.py ./
RUN useradd --system --uid 1001 loadgen
USER loadgen

EXPOSE 8000
# One worker process: the running test's counters live in memory
CMD ["gunicorn", "-w", "1", "--threads", "4", "-b", "0.0.0.0:8000", "loadgen:app"]
