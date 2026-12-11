BEGIN;
ALTER TABLE seven_tv_provider_items ADD COLUMN artwork_cipher text;
CREATE INDEX seven_tv_provider_series_artwork ON seven_tv_provider_items(account_id,generation,series_title,id) WHERE artwork_cipher IS NOT NULL;
COMMIT;
