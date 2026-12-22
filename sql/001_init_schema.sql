-- Blackwire Medallion Schema (Supabase Postgres + PostGIS)
-- Run in Supabase SQL Editor after enabling PostGIS.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS raw;
CREATE SCHEMA IF NOT EXISTS clean;
CREATE SCHEMA IF NOT EXISTS gold;

-- =========================================================
-- BRONZE (raw) - Append-only payloads & pipeline audit log
-- =========================================================

CREATE TABLE IF NOT EXISTS raw.pipeline_runs (
    run_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source       TEXT NOT NULL,
    status       TEXT NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
    rows_in      INTEGER DEFAULT 0,
    rows_out     INTEGER DEFAULT 0,
    duration_ms  INTEGER,
    error_msg    TEXT,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS raw.raw_ioda_events (
    id            BIGSERIAL PRIMARY KEY,
    entity_type   TEXT NOT NULL,
    entity_id     TEXT NOT NULL,
    source        TEXT NOT NULL,
    window_from   BIGINT NOT NULL,
    window_until  BIGINT NOT NULL,
    payload       JSONB NOT NULL,
    fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (entity_type, entity_id, source, window_from, window_until)
);

CREATE TABLE IF NOT EXISTS raw.raw_ripestat_snapshots (
    id            BIGSERIAL PRIMARY KEY,
    asn           BIGINT NOT NULL,
    endpoint      TEXT NOT NULL,
    snapshot_date DATE NOT NULL DEFAULT CURRENT_DATE,
    payload       JSONB NOT NULL,
    fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (asn, endpoint, snapshot_date)
);

CREATE TABLE IF NOT EXISTS raw.raw_radar_annotations (
    annotation_id TEXT PRIMARY KEY,
    payload       JSONB NOT NULL,
    fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS raw.raw_usgs_events (
    event_id      TEXT PRIMARY KEY,
    payload       JSONB NOT NULL,
    fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =========================================================
-- SILVER (clean) - Normalized time-series & GIS topology
-- =========================================================

CREATE TABLE IF NOT EXISTS clean.dim_asn (
    asn              BIGINT PRIMARY KEY,
    org_name         TEXT,
    country_iso      CHAR(2),
    upstream_asns    BIGINT[] DEFAULT '{}',
    announced_count  INTEGER,
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clean.dim_cables (
    cable_id      TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    rfs_year      INTEGER,
    length_km     INTEGER,
    owners        TEXT,
    geom          GEOMETRY(MultiLineString, 4326),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clean.dim_landing_points (
    point_id      TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    country_iso   CHAR(2),
    cable_ids     TEXT[] DEFAULT '{}',
    geom          GEOMETRY(Point, 4326),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_landing_points_geom
    ON clean.dim_landing_points USING GIST (geom);

CREATE TABLE IF NOT EXISTS clean.fct_signals_5m (
    entity_type     TEXT NOT NULL,
    entity_id       TEXT NOT NULL,
    source          TEXT NOT NULL,
    bucket_ts       TIMESTAMPTZ NOT NULL,
    metric_value    DOUBLE PRECISION,
    baseline_value  DOUBLE PRECISION,
    z_score_mod     DOUBLE PRECISION,
    pct_drop        DOUBLE PRECISION,
    is_missing      BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (entity_type, entity_id, source, bucket_ts)
);

CREATE INDEX IF NOT EXISTS idx_signals_5m_ts
    ON clean.fct_signals_5m (bucket_ts DESC);

CREATE TABLE IF NOT EXISTS clean.fct_quakes (
    event_id   TEXT PRIMARY KEY,
    magnitude  DOUBLE PRECISION,
    place      TEXT,
    event_ts   TIMESTAMPTZ NOT NULL,
    geom       GEOMETRY(Point, 4326)
);

CREATE INDEX IF NOT EXISTS idx_quakes_geom
    ON clean.fct_quakes USING GIST (geom);

-- =========================================================
-- GOLD (gold) - Public incidents, case files & scorecard
-- =========================================================

CREATE TABLE IF NOT EXISTS gold.incidents (
    incident_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type          TEXT NOT NULL,
    entity_id            TEXT NOT NULL,
    country_iso          CHAR(2),
    title                TEXT NOT NULL,
    start_ts             TIMESTAMPTZ NOT NULL,
    end_ts               TIMESTAMPTZ,
    severity_score       DOUBLE PRECISION NOT NULL DEFAULT 0,
    corroborated_signals TEXT[] NOT NULL DEFAULT '{}',
    child_asns           BIGINT[] NOT NULL DEFAULT '{}',
    status               TEXT NOT NULL DEFAULT 'open'
                         CHECK (status IN ('open', 'investigating', 'resolved', 'graded')),
    is_backtest          BOOLEAN NOT NULL DEFAULT false,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gold.case_files (
    case_id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id            UUID NOT NULL REFERENCES gold.incidents(incident_id) ON DELETE CASCADE,
    primary_verdict        TEXT NOT NULL CHECK (
        primary_verdict IN (
            'SUBSEA_CABLE_FAULT',
            'UPSTREAM_TRANSIT_OUTAGE',
            'LOCAL_ISP_OR_POWER',
            'SUSPECTED_SHUTDOWN',
            'BGP_ROUTE_LEAK_OR_HIJACK',
            'INCONCLUSIVE'
        )
    ),
    confidence             DOUBLE PRECISION NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    alternative_hypotheses JSONB NOT NULL DEFAULT '[]'::jsonb,
    supporting_evidence    JSONB NOT NULL DEFAULT '[]'::jsonb,
    contradicting_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
    summary                TEXT NOT NULL,
    tool_calls_used        INTEGER NOT NULL DEFAULT 0,
    trace_json             JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (incident_id)
);

CREATE TABLE IF NOT EXISTS gold.scorecard (
    incident_id       UUID PRIMARY KEY REFERENCES gold.incidents(incident_id) ON DELETE CASCADE,
    confirmed_outage  TEXT NOT NULL CHECK (confirmed_outage IN ('true', 'false', 'unknown')),
    cause_match       TEXT NOT NULL CHECK (cause_match IN ('match', 'partial', 'mismatch', 'unverifiable')),
    ground_truth_ref  TEXT,
    notes             TEXT,
    graded_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =========================================================
-- Row Level Security (Read-only public access on gold.*)
-- =========================================================

REVOKE ALL ON SCHEMA raw FROM anon, authenticated;
REVOKE ALL ON SCHEMA clean FROM anon, authenticated;
GRANT USAGE ON SCHEMA gold TO anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA gold TO anon, authenticated;

ALTER TABLE gold.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE gold.case_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE gold.scorecard ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_incidents" ON gold.incidents;
CREATE POLICY "public_read_incidents" ON gold.incidents FOR SELECT USING (true);

DROP POLICY IF EXISTS "public_read_case_files" ON gold.case_files;
CREATE POLICY "public_read_case_files" ON gold.case_files FOR SELECT USING (true);

DROP POLICY IF EXISTS "public_read_scorecard" ON gold.scorecard;
CREATE POLICY "public_read_scorecard" ON gold.scorecard FOR SELECT USING (true);
-- Grant full access to service_role for custom schemas (required by Supabase PostgREST)
GRANT USAGE, CREATE ON SCHEMA raw, clean, gold TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA raw, clean, gold TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA raw, clean, gold TO service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA raw, clean, gold TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA raw GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA clean GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA gold GRANT ALL ON TABLES TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA raw GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA clean GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA gold GRANT ALL ON SEQUENCES TO service_role;

NOTIFY pgrst, 'reload schema';
