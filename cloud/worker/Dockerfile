FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends mariadb-client \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /worker
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY enrollment_report.py backup_db.sh scheduler.sh ./
RUN chmod +x backup_db.sh scheduler.sh \
 && useradd --system --uid 1001 learnhub \
 && mkdir -p /var/lib/learnhub/reports /var/lib/learnhub/backups \
 && chown -R learnhub /var/lib/learnhub
USER learnhub

ENV REPORT_DIR=/var/lib/learnhub/reports \
    BACKUP_DIR=/var/lib/learnhub/backups

CMD ["./scheduler.sh"]
