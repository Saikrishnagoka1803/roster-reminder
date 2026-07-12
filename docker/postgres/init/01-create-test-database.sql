SELECT 'CREATE DATABASE roster_reminder_test OWNER roster_app'
WHERE NOT EXISTS (
  SELECT FROM pg_database WHERE datname = 'roster_reminder_test'
)\gexec
