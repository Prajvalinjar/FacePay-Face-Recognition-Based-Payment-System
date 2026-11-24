import sqlite3

conn = sqlite3.connect("palmpass.db")
c = conn.cursor()

c.execute("""
CREATE TABLE IF NOT EXISTS biometric_samples (
    id VARCHAR(36) PRIMARY KEY,
    enrollment_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    sample_index INTEGER NOT NULL,
    quality_status VARCHAR(30) NOT NULL DEFAULT 'VALID',
    pose_variation_metadata JSON NOT NULL DEFAULT '{}',
    model_version VARCHAR(50) NOT NULL DEFAULT 'mobilenet_v3_siamese_v1',
    processing_version VARCHAR(50) NOT NULL DEFAULT 'nir_clahe_v2',
    encrypted_embedding TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(enrollment_id) REFERENCES enrollments(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
)
""")

c.execute("CREATE INDEX IF NOT EXISTS ix_biometric_samples_enrollment_id ON biometric_samples(enrollment_id)")
c.execute("CREATE INDEX IF NOT EXISTS ix_biometric_samples_user_id ON biometric_samples(user_id)")

conn.commit()
conn.close()
print("Table biometric_samples created successfully.")
