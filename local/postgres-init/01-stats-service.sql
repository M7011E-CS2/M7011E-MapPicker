-- Local development only: stats-service's own database and user (AGENTS.md rule 1).
-- Postgres runs the files in /docker-entrypoint-initdb.d ONLY when the volume is empty.
-- Existing volume? Run this file by hand:
--   docker compose -f local/docker-compose.yml exec -T postgres psql -U user_service -d postgres < local/postgres-init/01-stats-service.sql
-- or start fresh (deletes local data): docker compose -f local/docker-compose.yml down -v
CREATE USER stats_service WITH PASSWORD 'stats_service';
CREATE DATABASE stats_service OWNER stats_service;
