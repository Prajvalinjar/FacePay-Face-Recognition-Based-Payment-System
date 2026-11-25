# Persistent CPU Container for FacePay FastAPI + Biometric ML Engine
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2

WORKDIR /app

# System libraries required by OpenCV headless & psycopg2/argon2
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libgomp1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r /app/backend/requirements.txt

# Copy backend code, Alembic migrations, and verified ML engine + checkpoints
COPY alembic.ini /app/alembic.ini
COPY backend /app/backend
COPY ml_engine /app/ml_engine

# Non-root execution for production security
RUN useradd --create-home --shell /bin/bash facepay && \
    chown -R facepay:facepay /app
USER facepay

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8000/health/ready || exit 1

CMD ["sh", "-c", "python -m alembic upgrade head && python -m backend.app.db.init_db && uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --workers 1"]
