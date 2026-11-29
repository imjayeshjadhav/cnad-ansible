# Autoscaler: Python service that runs `docker compose up --scale`. LOCAL DEMO ONLY: it needs
# the Docker socket (effectively root on the host), so it lives in the Compose `scaling`
# profile and is never deployed to AWS.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1

# The Docker CLI and the Compose plugin, copied from the official CLI image
COPY --from=docker:27-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:27-cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/lib/docker/cli-plugins/docker-compose

WORKDIR /srv
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY policy.py autoscaler.py ./

EXPOSE 8000
# One worker process: the replica history and the decision log live in memory
CMD ["gunicorn", "-w", "1", "--threads", "4", "-b", "0.0.0.0:8000", "autoscaler:app"]
