CREATE TABLE IF NOT EXISTS candidate_pools (
  chain_id BIGINT UNSIGNED NOT NULL,
  pool_id VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  token0 CHAR(42) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  token1 CHAR(42) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  body LONGTEXT NOT NULL,
  PRIMARY KEY (chain_id,pool_id),
  KEY by_token0 (chain_id,token0),
  KEY by_token1 (chain_id,token1)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS candidate_pool_states (
  chain_id BIGINT UNSIGNED NOT NULL,
  pool_id VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  body LONGTEXT NOT NULL,
  observed_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (chain_id,pool_id)
) ENGINE=InnoDB;
