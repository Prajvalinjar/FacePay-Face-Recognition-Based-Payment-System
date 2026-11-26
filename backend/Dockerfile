# FacePay FastAPI + Biometric ML Backend Dockerfile (Railway / CPU Production)
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    PORT=8000 \
    CUDA_VISIBLE_DEVICES="" \
    OMP_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1 \
    ONNXRUNTIME_LOG_SEVERITY_LEVEL=3

WORKDIR /app

# Install native runtime & build libraries required by OpenCV, ONNXRuntime, InsightFace, and healthcheck
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    curl \
    libglib2.0-0 \
    libgomp1 \
    libgl1 \
    && rm -rf /var/lib/apt/lists/*

# Install CPU-only PyTorch wheels first so requirements.txt never downloads ~2.5GB CUDA packages
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu \
    "torch>=2.4.0" "torchvision>=0.19.0" && \
    pip install --no-cache-dir -r backend/requirements.txt

# Copy Alembic config, backend application, and pretrained SCRFD / ArcFace / MiniFASNet models
COPY alembic.ini ./alembic.ini
COPY backend ./backend
COPY ml_engine ./ml_engine

# Run as non-root user with writable InsightFace/cache home directory
RUN useradd --create-home --shell /bin/bash facepay && \
    mkdir -p /home/facepay/.insightface && \
    chown -R facepay:facepay /app /home/facepay

USER facepay

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=45s --retries=3 \
    CMD sh -c 'curl -fsS http://127.0.0.1:${PORT:-8000}/health || exit 1'

CMD ["sh", "-c", "exec uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips=*"]
