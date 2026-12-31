# Encrypted backups in Cloudflare R2, away from this machine's provider. Every change ships within 5 minutes, so the
# database can be restored as it was at any moment of at least the last week. A second copy stays on this disk, out of
# reach of anyone who gets hold of a Cloudflare key.
{ config, pkgs, ... }:
let
  postgres = config.services.postgresql.finalPackage;
  inherit (config.services.postgresql) dataDir settings;
  credentials = "/var/lib/stargrep-secrets/backup.env";
  pgbackrest = "${pkgs.pgbackrest}/bin/pgbackrest --stanza=stargrep";
  record = name: ''
    psql -qd stargrep -v ON_ERROR_STOP=1 -c "insert into ops.checks (name, passed_at) values ('${name}', now())
      on conflict (name) do update set passed_at = excluded.passed_at"
  '';
  job = {
    after = [
      "stargrep-database.service"
      "network-online.target"
    ];
    wants = [ "network-online.target" ];
    unitConfig.ConditionPathExists = credentials;
    path = [ postgres ];
    serviceConfig = {
      Type = "oneshot";
      User = "postgres";
      EnvironmentFile = credentials;
      Nice = 10;
      CPUWeight = 20;
      IOWeight = 20;
    };
  };
  # Puts the newest backup and every change after it in place of the database, or stops at the moment given as its
  # argument, such as 2026-12-31 08:00:00+00.
  restore = pkgs.writeShellScriptBin "stargrep-restore" ''
    set -euo pipefail
    set -a
    . ${credentials}
    set +a
    systemctl stop cloudflared postgresql
    target=()
    if [ $# -gt 0 ]; then target=(--type=time "--target=$*" --target-action=promote); fi
    cd /
    ${pkgs.util-linux}/bin/runuser -u postgres -- ${pgbackrest} --delta "''${target[@]}" restore
    systemctl start postgresql stargrep-database stargrep-backup-setup cloudflared
  '';
in
{
  environment.systemPackages = [
    pkgs.pgbackrest
    restore
  ];
  # The bucket's name, its endpoint, and every secret come from the credentials file.
  environment.etc."pgbackrest/pgbackrest.conf".text = ''
    [global]
    # Postgres runs this to replay changes after a restore, and its service has no pgbackrest on its path.
    cmd=${pkgs.pgbackrest}/bin/pgbackrest
    repo1-type=s3
    repo1-path=/stargrep
    repo1-s3-region=auto
    repo1-s3-uri-style=path
    repo1-cipher-type=aes-256-cbc
    repo1-retention-full=2
    repo1-bundle=y
    repo1-block=y
    repo2-path=/var/lib/pgbackrest/local
    repo2-retention-full=1
    repo2-bundle=y
    repo2-block=y
    compress-type=zst
    compress-level=3
    process-max=3
    archive-async=y
    spool-path=/var/lib/pgbackrest
    log-level-console=info
    log-level-file=off
    lock-path=/run/pgbackrest
    start-fast=y

    [stargrep]
    pg1-path=${dataDir}
    pg1-socket-path=/run/postgresql
  '';

  systemd.tmpfiles.rules = [
    "d /var/lib/pgbackrest 0700 postgres postgres"
    "d /run/pgbackrest 0700 postgres postgres"
    "d /var/lib/stargrep-secrets 0700 root root"
  ];

  services.postgresql.settings = {
    archive_mode = "on";
    archive_command = "${pgbackrest} archive-push %p";
    archive_timeout = "5min";
  };
  systemd.services.postgresql.serviceConfig = {
    EnvironmentFile = "-${credentials}";
    ReadWritePaths = [
      "/var/lib/pgbackrest"
      "/run/pgbackrest"
    ];
  };

  # Opens the backup repository, which must exist before Postgres can ship its first change, and the table the daily check
  # in GitHub Actions reads over the same connection migrations use.
  systemd.services.stargrep-backup-setup = pkgs.lib.recursiveUpdate job {
    requires = [ "stargrep-database.service" ];
    wantedBy = [ "multi-user.target" ];
    script = ''
      # Creating it takes a lock that an upload in progress holds, so it happens only once.
      for repo in 1 2; do
        ${pgbackrest} --repo=$repo repo-ls archive/stargrep/archive.info | grep -q . || missing=1
      done
      [ -z "''${missing:-}" ] || ${pgbackrest} stanza-create
      psql -qd stargrep -v ON_ERROR_STOP=1 <<'SQL'
      create schema if not exists ops;
      create table if not exists ops.checks (name text primary key, passed_at timestamptz not null, used int);
      grant usage on schema ops to stargrep;
      grant select on ops.checks to stargrep;
      SQL
    '';
    serviceConfig.RemainAfterExit = true;
  };

  systemd.services.stargrep-disk = job // {
    script = ''
      used=$(df --output=pcent / | tail -1 | tr -dc 0-9)
      psql -qd stargrep -v ON_ERROR_STOP=1 -c "insert into ops.checks (name, passed_at, used) values ('disk', now(), $used)
        on conflict (name) do update set passed_at = excluded.passed_at, used = excluded.used"
    '';
  };
  systemd.timers.stargrep-disk = {
    wantedBy = [ "timers.target" ];
    timerConfig = {
      OnCalendar = "*:0/30";
      Persistent = true;
    };
  };

  # Runs after an update, and records it only once the machine runs what it built, so the daily check notices when
  # updates stop.
  systemd.services.nixos-upgrade.serviceConfig.ExecStartPost = "+${pkgs.writeShellScript "record-update" ''
    [ "$(readlink -f /run/current-system)" = "$(readlink -f /nix/var/nix/profiles/system)" ] || exit 0
    ${pkgs.util-linux}/bin/runuser -u postgres -- ${postgres}/bin/${pkgs.lib.trim (record "update")}
  ''}";

  systemd.services.stargrep-backup = job // {
    script = ''
      # A full copy on Sundays, and what changed since the last backup on the other days.
      type=$([ "$(date +%u)" = 7 ] && echo full || echo incr)
      # This disk first, so R2 being down does not cost that copy too.
      ${pgbackrest} --repo=2 --type=$type backup
      ${pgbackrest} --repo=1 --type=$type backup
      ${record "backup"}
    '';
  };
  systemd.timers.stargrep-backup = {
    wantedBy = [ "timers.target" ];
    timerConfig = {
      OnCalendar = "08:00";
      Persistent = true;
    };
  };

  # A backup counts once it has been restored. This one writes a row, waits until that change has shipped, restores R2's
  # newest backup and the changes after it into a spare folder, and starts a second Postgres on it with no network. The
  # row must be there, which only an unbroken chain of changes can bring back, and the repos table must read through.
  systemd.services.stargrep-restore-check = job // {
    script = ''
      target=/var/lib/pgbackrest/restore-check
      cleanup() { pg_ctl -D "$target" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$target"; }
      trap cleanup EXIT
      cleanup
      mkdir -m 700 "$target"
      canary="insert into ops.checks (name, passed_at) values ('canary', now())
        on conflict (name) do update set passed_at = excluded.passed_at returning passed_at"
      written=$(psql -qd stargrep -v ON_ERROR_STOP=1 -Atc "$canary")
      lsn=$(psql -d stargrep -Atc "select pg_current_wal_lsn()")
      segment=$(psql -d stargrep -Atc "select pg_walfile_name(pg_switch_wal())")
      shipped() { [ "$(psql -d stargrep -Atc "select last_archived_wal >= '$segment' from pg_stat_archiver")" = t ]; }
      for _ in $(seq 120); do shipped && break; sleep 1; done
      shipped
      # Replays from R2 alone, or the copy on this disk could stand in for a change R2 lacks.
      ${pgbackrest} --repo=1 --pg1-path="$target" --type=lsn --target="$lsn" --target-action=promote --archive-mode=off \
        --recovery-option=restore_command="${pgbackrest} --repo=1 --pg1-path=$target archive-get %f \"%p\"" restore
      # The real one is a read-only file in the Nix store, and is restored as one.
      rm "$target/postgresql.conf"
      cat > "$target/postgresql.conf" <<CONF
      listen_addresses = '''
      unix_socket_directories = '$target'
      port = 5499
      shared_buffers = 64MB
      max_connections = ${toString settings.max_connections}
      max_worker_processes = ${toString settings.max_worker_processes}
      archive_mode = off
      CONF
      echo "local all postgres peer" > "$target/pg_hba.conf"
      pg_ctl -D "$target" -w -t 1800 -l "$target/log" start || { cat "$target/log"; exit 1; }
      rows=$(psql -h "$target" -p 5499 -d stargrep -Atc "select count(owner) from repos")
      echo "restored repos: $rows"
      [ "$rows" -gt 0 ]
      for _ in $(seq 60); do
        restored=$(psql -h "$target" -p 5499 -d stargrep -Atc "select passed_at from ops.checks where name = 'canary'")
        [ "$restored" = "$written" ] && break
        sleep 1
      done
      [ "$restored" = "$written" ]
      ${record "restore"}
    '';
  };
  systemd.timers.stargrep-restore-check = {
    wantedBy = [ "timers.target" ];
    timerConfig = {
      OnCalendar = "Mon 12:00";
      Persistent = true;
    };
  };
}
