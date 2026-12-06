BEGIN;
CREATE TABLE seven_tv_profiles (
 id uuid PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES seven_tv_accounts(id) ON DELETE CASCADE,
 slot smallint NOT NULL CHECK(slot BETWEEN 1 AND 5),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 32),
 kids boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(account_id,slot), UNIQUE(account_id,id),
 CHECK(slot<>1 OR (id=account_id AND NOT kids))
);
INSERT INTO seven_tv_profiles(id,account_id,slot,name) SELECT id,id,1,'Principal' FROM seven_tv_accounts;
CREATE FUNCTION seven_tv_create_default_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO seven_tv_profiles(id,account_id,slot,name) VALUES(NEW.id,NEW.id,1,'Principal');
 RETURN NEW;
END $$;
CREATE TRIGGER seven_tv_default_profile AFTER INSERT ON seven_tv_accounts FOR EACH ROW EXECUTE FUNCTION seven_tv_create_default_profile();
ALTER TABLE seven_tv_sessions ADD COLUMN profile_id uuid;
UPDATE seven_tv_sessions SET profile_id=account_id;
ALTER TABLE seven_tv_sessions ALTER COLUMN profile_id SET NOT NULL;
ALTER TABLE seven_tv_sessions ADD FOREIGN KEY(account_id,profile_id) REFERENCES seven_tv_profiles(account_id,id) ON DELETE CASCADE;
ALTER TABLE seven_tv_favorites ADD COLUMN profile_id uuid;
UPDATE seven_tv_favorites SET profile_id=account_id;
ALTER TABLE seven_tv_favorites ALTER COLUMN profile_id SET NOT NULL;
ALTER TABLE seven_tv_favorites DROP CONSTRAINT seven_tv_favorites_pkey, ADD PRIMARY KEY(account_id,profile_id,catalog_id), ADD FOREIGN KEY(account_id,profile_id) REFERENCES seven_tv_profiles(account_id,id) ON DELETE CASCADE;
ALTER TABLE seven_tv_watch_progress ADD COLUMN profile_id uuid;
UPDATE seven_tv_watch_progress SET profile_id=account_id;
ALTER TABLE seven_tv_watch_progress ALTER COLUMN profile_id SET NOT NULL;
ALTER TABLE seven_tv_watch_progress DROP CONSTRAINT seven_tv_watch_progress_pkey, ADD PRIMARY KEY(account_id,profile_id,catalog_id), ADD FOREIGN KEY(account_id,profile_id) REFERENCES seven_tv_profiles(account_id,id) ON DELETE CASCADE;
CREATE INDEX seven_tv_profile_favorites_recent ON seven_tv_favorites(account_id,profile_id,created_at DESC);
CREATE INDEX seven_tv_profile_progress_recent ON seven_tv_watch_progress(account_id,profile_id,updated_at DESC);
COMMIT;
