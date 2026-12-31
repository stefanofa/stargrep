{
  description = "The server that runs Stargrep's production database";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
    disko.url = "github:nix-community/disko/latest";
    disko.inputs.nixpkgs.follows = "nixpkgs";
  };

  outputs =
    { nixpkgs, disko, ... }:
    {
      nixosConfigurations.puffin = nixpkgs.lib.nixosSystem {
        system = "x86_64-linux";
        # The addresses the scripts and the Alchemy program need too.
        specialArgs.facts = builtins.fromJSON (builtins.readFile ./facts.json);
        modules = [
          disko.nixosModules.disko
          ./system.nix
          ./postgres.nix
          ./backup.nix
          ./tunnel.nix
        ];
      };
    };
}
