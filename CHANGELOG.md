# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-15

### Added

- Solplanet (AISWEI) inverters read on the local network through the Solplanet
  dongle, without the cloud: API V2 over HTTPS (port 443) or HTTP (port 8484),
  API V1 over HTTP (port 8484), detected automatically.
- One device per inverter: production power, production today, total
  production index, voltage and current of each PV input, PV power of the
  hybrids, temperature, state with the error code, online flag.
- One device per battery of a hybrid inverter: level, charge and discharge
  power, charge and discharge indexes, temperature, state.
- One device for the energy meter: grid power (import +, export −), grid import
  and export indexes.
- Dashboard widget "Solar overview", scene trigger "Inverter state changed",
  scene action "Get the solar summary", and a "Test the connection" button.
- Every text in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-solplanet/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-solplanet/releases/tag/v1.0.0
