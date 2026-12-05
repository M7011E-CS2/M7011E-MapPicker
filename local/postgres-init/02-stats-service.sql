-- local/postgres-init/02-stats-service.sql
CREATE USER stats_service WITH PASSWORD 'stats_service';
CREATE DATABASE stats_service OWNER stats_service;