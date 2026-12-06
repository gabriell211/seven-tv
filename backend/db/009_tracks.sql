BEGIN;
CREATE TABLE IF NOT EXISTS seven_tv_subtitles (
 id uuid PRIMARY KEY,
 catalog_id uuid NOT NULL REFERENCES seven_tv_media(catalog_id) ON DELETE CASCADE,
 language text NOT NULL CHECK(language ~ '^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,3}$'),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 kind text NOT NULL DEFAULT 'subtitles' CHECK(kind IN ('subtitles','captions')),
 enabled boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS seven_tv_subtitles_catalog_idx ON seven_tv_subtitles(catalog_id) WHERE enabled;
COMMIT;
