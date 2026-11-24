import sqlite3

conn = sqlite3.connect("palmpass.db")
c = conn.cursor()

try:
    c.execute("ALTER TABLE biometric_templates ADD COLUMN hand_designation VARCHAR(20) DEFAULT 'Right'")
    print("Added hand_designation to biometric_templates")
except Exception as e:
    print("biometric_templates:", e)

try:
    c.execute("ALTER TABLE enrollments ADD COLUMN hand_designation VARCHAR(20) DEFAULT 'Right'")
    print("Added hand_designation to enrollments")
except Exception as e:
    print("enrollments:", e)

conn.commit()
conn.close()
print("Migration complete.")
