# The machine itself: disk, network, access, and updates. The database, its backups, and its tunnel have a file each.
{
  facts,
  pkgs,
  modulesPath,
  ...
}:
let
  # The release flake.nix names, so CI and the nightly update never follow two different ones.
  release = (builtins.fromJSON (builtins.readFile ./flake.lock)).nodes.nixpkgs.original.ref;
  background = {
    CPUWeight = 20;
    IOWeight = 20;
    MemoryHigh = "1200M";
    MemoryMax = "1800M";
  };
in
{
  imports = [ (modulesPath + "/profiles/qemu-guest.nix") ];

  system.stateVersion = "26.11";
  networking.hostName = "puffin";
  time.timeZone = "UTC";

  disko.devices.disk.main = {
    device = "/dev/vda";
    type = "disk";
    content = {
      type = "gpt";
      partitions = {
        boot = {
          size = "1M";
          type = "EF02";
        };
        root = {
          size = "100%";
          content = {
            type = "filesystem";
            format = "ext4";
            mountpoint = "/";
            mountOptions = [ "noatime" ];
          };
        };
      };
    };
  };
  boot.loader.grub.enable = true;
  boot.loader.grub.configurationLimit = 5;
  swapDevices = [
    {
      device = "/swapfile";
      size = 2048;
    }
  ];

  # The provider assigns one fixed address and runs no DHCP.
  networking.useDHCP = false;
  networking.usePredictableInterfaceNames = false;
  services.resolved.settings.Resolve = {
    LLMNR = false;
    MulticastDNS = false;
  };
  networking.nameservers = [
    "1.1.1.1"
    "8.8.8.8"
  ];
  systemd.network.enable = true;
  systemd.network.networks."10-public" = {
    matchConfig.Name = "eth0";
    address = [ "${facts.publicAddress}/${toString facts.prefixLength}" ];
    routes = [
      {
        Gateway = facts.gateway;
        GatewayOnLink = true;
      }
    ];
    networkConfig.IPv6AcceptRA = false;
  };

  # SSH is the only port the internet can reach. The tunnel connects outward, so Postgres needs no opening here.
  networking.nftables.enable = true;
  networking.firewall = {
    enable = true;
    allowedTCPPorts = [ 22 ];
    logRefusedConnections = false;
  };

  services.openssh = {
    enable = true;
    hostKeys = [
      {
        path = "/etc/ssh/ssh_host_ed25519_key";
        type = "ed25519";
      }
    ];
    settings = {
      PermitRootLogin = "prohibit-password";
      PasswordAuthentication = false;
      KbdInteractiveAuthentication = false;
      AuthenticationMethods = "publickey";
      AllowUsers = [
        "root"
        "migrate"
      ];
      X11Forwarding = false;
      AllowAgentForwarding = false;
      MaxAuthTries = 3;
      LoginGraceTime = 20;
      # Slows down an address that keeps failing to sign in, then drops it for a while.
      PerSourcePenalties = "authfail:30s max:1h";
    };
    extraConfig = ''
      Match User migrate
        AllowTcpForwarding local
        AllowStreamLocalForwarding no
    '';
  };

  users.mutableUsers = false;
  users.users.root.openssh.authorizedKeys.keyFiles = [ ./keys/operator.pub ];
  # CI signs in as this user to run migrations. It gets no shell and can open one thing, a connection to Postgres.
  users.groups.migrate = { };
  users.users.migrate = {
    isSystemUser = true;
    group = "migrate";
    shell = "${pkgs.shadow}/bin/nologin";
    openssh.authorizedKeys.keys = [
      ''restrict,port-forwarding,permitopen="${facts.databaseAddress}:${toString facts.databasePort}" ${builtins.readFile ./keys/migrate.pub}''
    ];
  };

  # The machine follows main. Each night it builds the config there on the newest nixpkgs of its release, which carries
  # the security fixes, and restarts only when the kernel changed.
  system.autoUpgrade = {
    enable = true;
    flake = "github:stefanofa/stargrep?dir=infra/host#puffin";
    flags = [
      "--override-input"
      "nixpkgs"
      "github:NixOS/nixpkgs/${release}"
      "--no-write-lock-file"
    ];
    dates = "10:00";
    allowReboot = true;
    rebootWindow = {
      lower = "10:00";
      upper = "11:00";
    };
  };
  nix.settings.experimental-features = [
    "nix-command"
    "flakes"
  ];
  nix.settings.allowed-users = [ "root" ];
  nix.gc = {
    automatic = true;
    dates = "weekly";
    options = "--delete-older-than 14d";
  };
  # An update must not take memory or processor time from the database. As root it would build outside the daemon, so it
  # is told to use it.
  systemd.services.nix-daemon.serviceConfig = background;
  systemd.services.nixos-upgrade = {
    environment.NIX_REMOTE = "daemon";
    serviceConfig = background;
  };

  boot.kernel.sysctl = {
    "vm.swappiness" = 5;
    "vm.dirty_background_bytes" = 67108864;
    "vm.dirty_bytes" = 268435456;
    "kernel.dmesg_restrict" = 1;
    "kernel.kptr_restrict" = 2;
    "kernel.unprivileged_bpf_disabled" = 1;
    "net.core.bpf_jit_harden" = 2;
    "net.ipv4.conf.all.accept_redirects" = 0;
    "net.ipv4.conf.all.send_redirects" = 0;
    "net.ipv4.conf.all.rp_filter" = 1;
    "net.ipv4.tcp_syncookies" = 1;
  };

  services.journald.settings.Journal = {
    SystemMaxUse = "500M";
    MaxRetentionSec = "30day";
  };
  documentation.enable = false;
  environment.defaultPackages = [ ];
}
