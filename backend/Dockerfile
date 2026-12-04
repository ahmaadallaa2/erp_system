# Wethaq backend image (Django + DRF under gunicorn).
# Built from backend/ as the context. CPU only: the demo must run without a GPU (NFR-12).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/app/.cache/huggingface

WORKDIR /app

# CPU-only torch first, so sentence-transformers does not pull several GB of CUDA wheels.
COPY requirements.txt .
RUN pip install torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install -r requirements.txt

COPY . .

# Static files are collected at build time; this needs no database and no real secret.
RUN SKIP_DOTENV=True DEBUG=True SECRET_KEY=build-only python manage.py collectstatic --noinput

# Commit of the code in this image, recorded in synthetic dataset manifests (spec F-17).
# The build context has no .git: pass --build-arg GIT_COMMIT=$(git rev-parse HEAD).
ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=${GIT_COMMIT}

RUN useradd --create-home --uid 1000 app \
 && mkdir -p /app/media /app/.cache/huggingface /app/evaluation/datasets \
 && chown -R app:app /app/media /app/.cache /app/evaluation/datasets
USER app

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health/', timeout=4).status == 200 else 1)"

# --timeout 150: a CPU LLM call can take up to 60 s and a question up to 120 s (NFR-07, architecture 3.1).
# Threaded workers so one slow question does not block other requests.
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 2 --threads 4 --timeout 150 --access-logfile -"]
