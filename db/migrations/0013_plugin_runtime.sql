-- The host owns one row per installed Wasm extension using storage or tasks.
-- The activation epoch is the fence for old workers, including other replicas.
CREATE TABLE plugin_runtime (
    plugin_id varchar(40) PRIMARY KEY,
    epoch varchar(20) NOT NULL,
    data text NOT NULL DEFAULT '{}' CHECK (octet_length(data) <= 1024 AND json_typeof(data::json) = 'object'),
    next_run timestamptz,
    last_run timestamptz,
    note text NOT NULL DEFAULT '' CHECK (octet_length(note) <= 512)
);
