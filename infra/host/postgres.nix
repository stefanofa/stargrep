# Stargrep's database, sized for this machine's 4 GB of memory, 6 cores, and fast local disk.
{
  config,
  facts,
  pkgs,
  ...
}:
let
  secrets = "/var/lib/stargrep-secrets";
in
{
  # An address only this machine has. The tunnel dials it, since Cloudflare routes to private addresses, not to loopback.
  systemd.network.netdevs."20-database".netdevConfig = {
    Name = "database";
    Kind = "dummy";
  };
  systemd.network.networks."20-database" = {
    matchConfig.Name = "database";
    address = [ "${facts.databaseAddress}/32" ];
  };

  # Lets Postgres start before that address is up. Without it, a boot in the wrong order would leave it unreachable.
  boot.kernel.sysctl."net.ipv4.ip_nonlocal_bind" = 1;

  services.postgresql = {
    enable = true;
    package = pkgs.postgresql_18;
    extensions = extensions: [ extensions.pgvector ];
    initdbArgs = [
      "--data-checksums"
      "--locale-provider=builtin"
      "--builtin-locale=C.UTF-8"
      "--encoding=UTF8"
    ];
    enableTCPIP = false;
    ensureDatabases = [ "stargrep" ];
    ensureUsers = [
      {
        name = "stargrep";
        ensureDBOwnership = true;
      }
    ];
    # The system's own postgres user signs in over the socket. The app's role is the only one that can use a password,
    # and only to its own database, over TLS.
    authentication = pkgs.lib.mkForce ''
      local   all       postgres                 peer
      hostssl stargrep  stargrep  ${facts.databaseAddress}/32   scram-sha-256
    '';
    settings = {
      listen_addresses = pkgs.lib.mkForce facts.databaseAddress;
      port = pkgs.lib.mkForce facts.databasePort;
      ssl = true;
      ssl_cert_file = "/var/lib/postgresql/tls/server.crt";
      ssl_key_file = "/var/lib/postgresql/tls/server.key";
      ssl_min_protocol_version = "TLSv1.3";
      password_encryption = "scram-sha-256";

      max_connections = 60;
      shared_buffers = "1GB";
      huge_pages = "try";
      effective_cache_size = "2800MB";
      work_mem = "16MB";
      maintenance_work_mem = "256MB";
      autovacuum_work_mem = "128MB";

      # Random reads on this disk cost about as much as sequential ones, and it serves many at once.
      random_page_cost = 1.1;
      effective_io_concurrency = 64;
      io_method = "worker";
      io_workers = 4;
      max_worker_processes = 12;
      max_parallel_workers = 6;
      max_parallel_workers_per_gather = 2;
      max_parallel_maintenance_workers = 3;

      wal_level = "replica";
      wal_compression = "lz4";
      min_wal_size = "512MB";
      max_wal_size = "4GB";
      checkpoint_timeout = "15min";

      autovacuum_vacuum_scale_factor = 0.05;
      autovacuum_analyze_scale_factor = 0.02;
      autovacuum_vacuum_cost_limit = 1000;

      # Loads what was in memory before a restart, so an update does not leave the site slow.
      shared_preload_libraries = "pg_stat_statements,pg_prewarm";
      "pg_stat_statements.max" = 5000;
      track_io_timing = true;
      log_min_duration_statement = 2000;
      log_checkpoints = true;
      log_lock_waits = true;
      idle_in_transaction_session_timeout = "60s";
      tcp_keepalives_idle = 60;
    };
  };

  # Exactly what shared_buffers and Postgres's other shared memory need, in 2 MB pages.
  boot.kernel.sysctl."vm.nr_hugepages" = 580;

  systemd.services.postgresql.serviceConfig = {
    # After a restore it first replays every change since the backup, which can take longer than the default 2 minutes.
    TimeoutStartSec = "infinity";
    # Under memory pressure the kernel ends something else first.
    OOMScoreAdjust = -900;
    Environment = [ "PG_OOM_ADJUST_FILE=/proc/self/oom_score_adj PG_OOM_ADJUST_VALUE=0" ];
  };

  # Only the tunnel on this same machine and CI's SSH forward see this certificate, and both arrive already encrypted.
  systemd.services.postgresql-tls = {
    before = [ "postgresql.service" ];
    requiredBy = [ "postgresql.service" ];
    unitConfig.ConditionPathExists = "!/var/lib/postgresql/tls/server.key";
    path = [ pkgs.openssl ];
    script = ''
      umask 077
      mkdir -p /var/lib/postgresql/tls
      cd /var/lib/postgresql/tls
      openssl req -new -x509 -days 7300 -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 \
        -subj /CN=stargrep-database -addext subjectAltName=IP:${facts.databaseAddress} -keyout server.key -out server.crt
      chown -R postgres:postgres /var/lib/postgresql/tls
    '';
    serviceConfig.Type = "oneshot";
  };

  # The password arrives as a file, so it never enters the repo or the world-readable Nix store. The extensions need a
  # superuser, which the app's role is not.
  systemd.services.stargrep-database = {
    after = [ "postgresql.target" ];
    requires = [ "postgresql.target" ];
    wantedBy = [ "multi-user.target" ];
    unitConfig.ConditionPathExists = "${secrets}/database-password";
    path = [ config.services.postgresql.package ];
    script = ''
      psql -v ON_ERROR_STOP=1 -d stargrep <<'SQL'
      \set password `cat "$CREDENTIALS_DIRECTORY/password"`
      set log_min_duration_statement = -1;
      alter role stargrep password :'password';
      create extension if not exists vector;
      alter extension vector update;
      create extension if not exists pg_stat_statements;
      grant pg_read_all_stats to stargrep;
      SQL
    '';
    serviceConfig = {
      Type = "oneshot";
      RemainAfterExit = true;
      User = "postgres";
      LoadCredential = "password:${secrets}/database-password";
    };
  };
}
