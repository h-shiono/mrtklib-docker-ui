# Tools

Tools holds one-shot jobs, in a sidebar:

| Group | Tool |
|---|---|
| Conversion | [RINEX Converter](#rinex-converter), [Hatanaka (CRX)](#hatanaka-crx) |
| Utilities | [Time Converter](#time-converter) |
| Download | [CORS Stations, IGS Products, QZSS L6](#download), [Credentials](#credentials) |
| AI | [AI Settings](#ai-settings) |

A conversion keeps running, with its log, while another tool is open. The
download forms keep what you entered.

## RINEX Converter

`mrtk convert` (MRTKLIB's convbin) writes RINEX from receiver logs.

- Every convbin input format: u-blox, Septentrio SBF, Quectel QGC
  (LG290P), NovAtel, BINEX, Trimble RT17, RTCM 2 / 3, and RINEX itself (to
  re-process it).
- Collapsible option groups: Time Range, Signal Options, RINEX Header, Debug.
- A preview of the command before it runs.
- A preview of the RINEX file afterwards: the header and the first epochs.

## Hatanaka (CRX)

Compresses RINEX to CRX, or decompresses CRX to RINEX, with optional gzip
(`rnx2crx` / `crx2rnx`, bundled in the image). Inputs come from `/data` or
`/workspace`; outputs go to `/workspace`.

## Time Converter

Converts both ways between calendar date / UTC, GPS week and time of week, and
day of year / session.

## Download

Downloads data into `/workspace/downloads/`. Choose a source in the sidebar and
set it up on the left. The right side lists every file asked for since the
server started, with its size, its status and, if it failed, the reason.

- **CORS Stations:** observations of GSI's GEONET in Japan (needs a GSI
  account).
- **IGS Products:** products from NASA CDDIS (needs a NASA Earthdata account),
  and the IGS antenna file `igs20.atx` (no account).
- **QZSS L6:** CLAS (L6D), and MADOCA orbit / clock (L6E, PRN 204 to 207 and
  209 to 211) and ionosphere (L6D, PRN 200 and 201).

Products from CDDIS and GEONET data have not been tested yet.

### Credentials

Shows which accounts are set, and saves, replaces or deletes them. Accounts set
in `.netrc` or in environment variables take priority and cannot be changed
here. See [Credentials](../getting-started/credentials.md).

## AI Settings

The Anthropic API key and model for the **Config Assistant**, which writes a
Real-time or Post-processing configuration from a description. The key is
stored in `/workspace/.ai_settings.toml` and sent to `api.anthropic.com` only.
