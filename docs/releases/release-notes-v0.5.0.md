# v0.5.0

Released 2026-12-02. This is the first release without the `-alpha` suffix.
It focuses on safe defaults, a status you can trust and baseline quality,
and pins MRTKLIB 0.7.19.

```bash
docker pull hatognss/mrtklib-docker-ui:0.5.0
# or
docker pull ghcr.io/h-shiono/mrtklib-docker-ui:0.5.0
```

From this release on, the image is also tagged `latest` and `0.5`.

## Before you upgrade

Read [Upgrading to v0.5.0](../deployment/upgrade.md#upgrading-to-v050). In
short:

- **With Docker Compose, the UI answers on this computer only.** The port is
  published on `127.0.0.1:8080`. To open the UI from another machine, set
  `MRTK_BIND=0.0.0.0` in `.env` together with `MRTK_AUTH_TOKEN`, or use an
  SSH tunnel or a reverse proxy; see
  [Security and network access](../deployment/security.md). A container
  started with `docker run -p 8080:8000` is not changed.
- **Your own presets now load.** Presets saved in v0.4.x loaded as the
  default settings. Load each one, check it and save it again.
- **Imported TOML keeps every key**, including keys the form has no field
  for, and they now reach `mrtk`.
- **Results can change** with MRTKLIB 0.7.19, and because the Real-time base
  station's Max Avg Epochs and Init Reset now take effect.

## New

- **Optional access token** (`MRTK_AUTH_TOKEN`): every API and WebSocket
  route needs it; the browser signs in once, and scripts send
  `Authorization: Bearer <token>`.
- **Header status**: the API state is checked every 5 s (`API: LOST` when the
  server stops answering), and a dot beside each screen shows a process
  running there. Real-time and Post-processing failures show their cause.
- **Settings are read-only while their process runs**: the Real-time and
  Post-processing configuration, and a running stream's input and outputs.
- **Post-processing Stop** ends `mrtk post` on the server; the output so far
  stays, and a reloaded page follows the running job.
- **CLAS to RTCM3 over Browser serial**: the browser opens the receiver port
  on its own computer, sends the SBF to the pipeline and writes the RTCM3
  back. Checked with a mosaic-G5 in Chrome on macOS.
- **GPS / QZS frequency `auto`**, MRTKLIB 0.7.19's default.
- **Documentation site** at <https://h-shiono.github.io/mrtklib-docker-ui/>:
  install, every screen, task guides, security, upgrading, supported
  receivers and correction services, and the TOML keys the UI writes.

## Changed

- MRTKLIB 0.7.19 (from 0.7.17). What changes in results is listed in
  [Upgrading](../deployment/upgrade.md).
- User presets are saved as MRTKLIB TOML, the `export-conf` output.
- Options that only one of `mrtk post` / `mrtk run` reads are disabled in the
  other mode, with a note.

## Fixed

- Post-processing deleted an uncompressed file in `/workspace` next to a
  compressed input.
- The Time Range in Post-processing and the RINEX Converter was passed to
  `mrtk` the wrong way: the start's time of day and the end were ignored.
- The Real-time base station's Max Avg Epochs and Init Reset never reached
  `mrtk run`.
- A saved user preset loaded as the default settings.

Every change is in the
[Changelog](https://github.com/h-shiono/mrtklib-docker-ui/blob/main/CHANGELOG.md#050---2026-12-02).
