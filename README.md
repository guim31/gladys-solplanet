# Solplanet for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com) that reads
**Solplanet inverters** (AISWEI, also sold as Rahvolt and VoltX) **over the local network**,
through the Solplanet Wi-Fi or LAN dongle, without the cloud — like the community Home Assistant
integration `home-assistant-solplanet`. Inverters, the battery of a hybrid and the energy meter.
Read only.

> **Developed without the hardware: feedback welcome.** The decoding follows the Home Assistant
> integration and is tested against real dongle answers its users published, but it was never run
> against a real dongle. Please report what works and what does not in the
> [issues](https://github.com/guim31/gladys-solplanet/issues).

This project is not affiliated with Solplanet or AISWEI.

## Features

- **One device per inverter**: production power, production today, **total production** (the
  `energy-production-sensor` index), voltage and current of each PV input, PV power of the
  hybrids, inverter temperature, **inverter state** (with the error code) and an **online** flag.
- **One device per battery** (hybrid inverters, V2 dongles): level, charge and discharge power,
  charge and discharge indexes, temperature, state.
- **One device for the energy meter** when the dongle reads one: grid power (import +, export −),
  grid import and export indexes.
- **Automatic protocol detection**: API V2 over HTTPS (port 443, self-signed certificate) or HTTP
  (port 8484), API V1 over HTTP (port 8484). One request at a time per dongle.
- **Dashboard widget** "Solar overview": live tiles (production, today, grid, battery), the
  24-hour curve and a status list, each optional block can be hidden.
- **Scene trigger** _Inverter state changed_ (fault, back to normal, offline) and **scene action**
  _Get the solar summary_ (the last reading and a sentence ready to send).
- A **Test the connection** button, a transport badge per device (local, unreachable).
- Every text in English, French, German and Spanish.

## Requirements

- Gladys Assistant **5.1.0** or later (widgets, scene triggers and actions).
- A Solplanet inverter with its smart dongle on the same network as Gladys, ideally with a fixed IP
  address, reachable on TCP port 443 or 8484. No login and no cloud account.

## Installation

1. In Gladys, open **Integrations** → **Install from GitHub** and enter the address of this
   repository: `https://github.com/guim31/gladys-solplanet` (or install **Solplanet** from the
   catalog once it is listed).
2. In **Configuration**, enter the IP address of the dongle; save, then click **Test the
   connection**.
3. Open the **Discover** tab and add the inverter, the battery and the meter.

The user guide is in [`docs/en.md`](docs/en.md) (also in [French](docs/fr.md),
[German](docs/de.md) and [Spanish](docs/es.md)); Gladys links it from the Configuration screen.

## How it works

- **API V2**: `getdev.cgi?device=2` lists the inverters, `getdevdata.cgi?device=2&sn=<serial>`
  reads one, `getdevdata.cgi?device=4&sn=<serial>` its battery, `getdevdata.cgi?device=3` the
  meter and `getdev.cgi?device=3` its name. **API V1**: `invinfo.cgi`, `invdata.cgi?sn=`,
  `emeter.cgi`, `pwrlim.cgi`. The protocol that answers is found once and kept in `/data`; three
  refusals in a row probe again.
- **Refreshing**: the container polls on its own timer (30 s to 5 min, 60 s by default, the pace
  the Home Assistant integration recommends for these small dongles); the devices are published
  with `should_poll: false`. Only the changed values are sent, with a heartbeat every 6 hours.
- **At night**, most dongles go off with the inverter, and some list a placeholder inverter until
  sunrise (ignored): the devices show _Offline_, come back from `/data` after a restart, and a
  cumulative counter is never published lower than before.

## Limits

- Read only, on purpose: no battery mode, schedule or power limit is changed.
- Local only: a dongle that does not answer on the local network cannot be read.
- Batteries need a V2 dongle; a sub-meter is not read.
- Developed and tested without a real dongle (see above).

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
```

The tests run against the SDK's fake Gladys and fake dongles over HTTP on `127.0.0.1`: no
network. See [`CLAUDE.md`](CLAUDE.md) for the project rules.

## Credits

- [`zbigniewmotyka/home-assistant-solplanet`](https://github.com/zbigniewmotyka/home-assistant-solplanet)
  (MIT, Zbigniew Motyka and contributors): the dongle API, field names, scales and state codes,
  and the real answers published in its issues, used as test fixtures (`test/fixtures/solplanet`,
  serial numbers replaced).
- [`calvinbui/home-assistant-solplanet`](https://github.com/calvinbui/home-assistant-solplanet)
  (MIT): the HTTPS / HTTP / V1 detection order and the advice not to overload the dongle.
- Cover: the official Solplanet logo, from [solplanet.net](https://solplanet.net), on the
  brand colour.
- The Gladys Assistant [integration template and SDK](https://github.com/GladysAssistant).

## License

[Apache-2.0](LICENSE). Solplanet and AISWEI are trademarks of their owner; this project is not
affiliated with them.
