-- Local development only: demo-service's own database and user (AGENTS.md rule 1).
-- Postgres runs the files in /docker-entrypoint-initdb.d ONLY when the volume is empty.
-- Existing volume? Run this file by hand:
--   docker compose -f local/docker-compose.yml exec -T postgres psql -U user_service -d postgres < local/postgres-init/02-demo-service.sql
-- or start fresh (deletes local data): docker compose -f local/docker-compose.yml down -v
CREATE USER demo_service WITH PASSWORD 'demo_service';
CREATE DATABASE demo_service OWNER demo_service;
