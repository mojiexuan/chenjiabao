-- The business workers have no Wasm registry. Give them a small transactional
-- projection of the current grants, without loading package binaries on writes.
CREATE TABLE plugin_event_subscriptions (
    plugin_id text NOT NULL,
    epoch text NOT NULL,
    grants text[] NOT NULL,
    PRIMARY KEY (plugin_id, epoch),
    UNIQUE (plugin_id)
);

-- Retain valid subscriptions on upgrade. Invalid control records remain intact
-- for the registry's normal recovery path, with no implicit grants.
WITH packages AS (
    SELECT CASE WHEN pg_input_is_valid(value, 'jsonb') THEN value::jsonb END AS data
    FROM site_settings WHERE key = 'pluginPackages'
), subscriptions AS (
    SELECT p.key AS plugin_id, p.value->>'epoch' AS epoch,
           ARRAY(SELECT permission FROM unnest(ARRAY['events.posts','events.comments','events.links']) permission
                 WHERE p.value->'grants' @> jsonb_build_array(permission)) AS grants
    FROM packages, jsonb_each(CASE WHEN jsonb_typeof(data) = 'object' THEN data END) p
    WHERE p.value->'enabled' = 'true'::jsonb AND jsonb_typeof(p.value->'grants') = 'array'
)
INSERT INTO plugin_event_subscriptions (plugin_id, epoch, grants)
SELECT s.plugin_id, s.epoch, s.grants FROM subscriptions s
JOIN site_settings ledger ON ledger.key = 'pluginEvents.' || s.plugin_id
WHERE cardinality(s.grants) > 0
  AND CASE WHEN pg_input_is_valid(ledger.value, 'jsonb') THEN ledger.value::jsonb->>'epoch' END = s.epoch;

-- One independently acknowledged delivery per subscription. Revocation also
-- discards undelivered work from the old activation in the same transaction.
CREATE TABLE plugin_event_outbox (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    plugin_id text NOT NULL,
    epoch text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    available_at timestamptz DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    FOREIGN KEY (plugin_id, epoch)
        REFERENCES plugin_event_subscriptions (plugin_id, epoch) ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE INDEX plugin_event_outbox_pending
    ON plugin_event_outbox (plugin_id, id) WHERE available_at IS NOT NULL;
