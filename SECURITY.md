# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- **Secrets**: none. The Solplanet dongle has no login on its local
  interface, and the integration uses no cloud account.
- **`/data`** (`solplanet-state.json`): per configured dongle, the protocol it
  answers (API version, scheme, port), the serial number, model and firmware of
  each inverter, the features shown for the inverters, batteries and meter, the
  meter serial and name; the last value of each cumulative counter.
- **Network**: the dongles on the local network only, over HTTPS on port 443
  (their certificate is self-signed, so it is not verified) or plain HTTP on
  port 8484. The integration only reads (`getdev.cgi`, `getdevdata.cgi`, and
  the V1 equivalents): it never calls `setting.cgi` nor `fdbg.cgi`, so nothing
  is written to the dongle, the inverter or the battery.
- **Logs**: the address of the dongle and the last four characters of a serial
  number at most.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the Solplanet dongles, inverters and batteries the integration talks to.
