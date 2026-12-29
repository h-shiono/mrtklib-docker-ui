# Upgrading

## How to upgrade

Your data stays where it is: outputs, presets, logs and stored credentials are
in `/workspace` on the host, and a new image reads them as they are.

=== "Docker Compose (build from source)"

    ```bash
    git fetch --tags
    git checkout v<version>
    # set APP_VERSION=<version> in .env, if you use it
    docker compose up -d --build
    ```

=== "docker run"

    ```bash
    docker pull hatognss/mrtklib-docker-ui:<version>
    docker rm -f mrtklib-web-ui
    docker run -d --name mrtklib-web-ui ... hatognss/mrtklib-docker-ui:<version>
    ```

    Use the same options as before; [Install](../getting-started/install.md)
    shows them.

The container restart stops anything that runs in it: a Real-time run, the
Streams relays, a Monitor session. Start them again afterwards.

Read the upgrade notes of every minor version between yours and the new one.
A change that needs something from most users only comes in a minor release
(v0.4.0, v0.5.0, …), and its notes say what to do. A patch release
(v0.5.1, …) needs nothing for the usual configurations; its release notes name
the exceptions, if there are any.

## MRTKLIB versions

Each release of the UI is built with one MRTKLIB release, pinned in
`.mrtklib-version`. The configuration the UI writes is MRTKLIB's TOML, so it
follows that version.

| UI | MRTKLIB |
|---|---|
| v0.5.2 – v0.5.3 | 0.7.21 |
| v0.5.0 – v0.5.1 | 0.7.19 |
| v0.4.4 – v0.4.9 | 0.7.17 |
| v0.3.1 – v0.4.3 | 0.7.11 |
| v0.3.0 | 0.7.6 |
| v0.2.x | 0.6.5 |
| v0.1.0 | 0.6.4 |

- MRTKLIB is updated together with a UI release, never on its own.
- When an MRTKLIB update changes the TOML or a result in a way most users have
  to act on, the UI release that brings it is a minor one, and its upgrade notes
  carry MRTKLIB's. Otherwise it can come in a patch release.
- The `MRTKLIB_BRANCH` build argument builds the image with another MRTKLIB
  branch or tag. That works for trying a version out, but it is not
  supported: the form follows the pinned version.

Older configurations:

- **TOML from MRTKLIB 0.5.0 – 0.7.5.** MRTKLIB 0.7.6 renamed sections and
  keys, and still reads the old names. The UI imports them too; export or save
  the configuration to write it with the current names.
- **`.conf` from RTKLIB or MRTKLIB before 0.5.0.** The UI imports TOML only.
  Convert the file with MRTKLIB's
  [`conf2toml.py`](https://github.com/h-shiono/MRTKLIB/blob/main/scripts/tools/conf2toml.py)
  first.

## Upgrading to v0.5.3

If you set up a Septentrio receiver with a preset in **Streams → Receiver**, load
the preset again, press **Apply**, then **Save to boot**. This includes the
MADOCA-PPP preset applied with v0.5.2. The old presets left out the raw navigation
messages, and Real-time could wait up to two hours for the ephemerides. The
BeiDou B2b preset has not changed.

Over a serial port, use 115200 baud or more, because the presets output more data.
Nothing else changes: MRTKLIB and the configurations stay the same.

## Upgrading to v0.5.2

There is no setting to change first: v0.5.2 converts your configurations when it
reads them. It moves from MRTKLIB 0.7.19 to 0.7.21, and some results change.
Two cases need a look: a preset you saved from the bundled MADOCA preset, and PPP
with `igs` and Broadcast. Both are described below.

### Configurations are converted

This applies to your presets, to TOML you import, and to the settings the
browser remembers. A preset file itself changes only when you save it again.

- **AR Significance Level `0.1%` becomes `5%`**, except for CLAS VRS-RTK. The
  UI wrote `0.1%` by default, and MRTKLIB up to 0.7.19 used 5 % for it in CLAS
  PPP-RTK. MRTKLIB now applies the value as written, and with 0.1 % CLAS can
  stop fixing. VRS-RTK keeps `0.1%`, which it always applied. The default for
  a new configuration is 5 % in every mode.
- **Satellite Ephemeris follows the correction source.** MRTKLIB now refuses a
  pair that does not match, such as CLAS PPP-RTK with Broadcast. The form
  offers only the values that match, and corrects the others. The correction
  source stays, with one exception: `igs` with an SSR ephemeris becomes
  `igs-rts`, which gives the same solution. `igs` with Broadcast becomes
  Precise, so it needs SP3 and clock files.
- **Excl QZS Ref** is gone. It never had an effect.
- **A TOML without a positioning mode** is read as *Single*, as `mrtk` does. It
  was read as *Kinematic*. Files the UI wrote always have a mode.

Three cases are not converted:

- a preset you saved from **QZSS MADOCA (PPP-Kinematic)**. The bundled preset
  resolved ambiguities for GPS only, and the UI cannot tell that from your own
  choice. Load the bundled preset again, or check all four constellations under
  **PPP-AR Systems** and save.

- a TOML exported from an older version that you give directly to `mrtk`
  0.7.20 or later, outside the UI. Import it and export it again.
- a TOML with `alpha = "0.1%"` and without `exclude_qzs_ref`: written by hand,
  or converted from a `.conf` with MRTKLIB's `conf2toml.py`.
  The UI takes that value as your choice and keeps it.

The Septentrio receiver presets in Streams have to be applied again, see
[Upgrading to v0.5.3](#upgrading-to-v053).

### Results that change

From MRTKLIB [0.7.20](https://h-shiono.github.io/MRTKLIB/releases/release-notes-v0.7.20/):

- **CLAS:** an epoch whose single-point position failed is no longer written,
  so the Result Viewer can show gaps where there were wrong positions.
- **CLAS PPP-RTK with QZSS AR off:** QZSS stays in the float solution.
- **CLAS VRS-RTK:** errors in the filter are corrected, so its results move.
- **RTK with ionosphere `dual-freq`:** Galileo is used. RTK with receiver
  dynamics also changes when a velocity component is zero.
- **Real-time with GLONASS L2** from Septentrio, NovAtel or Javad: L2C/A is
  used first, as in Post-processing.
- **Slip LG `0`** turns that test off in every engine.

From MRTKLIB [0.7.21](https://h-shiono.github.io/MRTKLIB/releases/release-notes-v0.7.21/):

- **PPP, every service:** ambiguities are kept through gaps in the
  corrections.
- **PPP with IGS products:** the inter-system bias, and the slip test at
  intervals over 30 s.
- **SouthPAN PVS** (rates) and **Galileo HAS** (when the mask changes).
- **GLONASS** single-point positioning from RINEX 3.05 navigation files.
- **Post-processing** ends as failed when the run is not possible, for example
  without navigation data. It used to end as completed.
- **Streams, NTRIP Server** without a user name now sends its password.

## Upgrading to v0.5.0

v0.5.0 is the first release without the `-alpha` suffix. Coming from any
v0.4.x, check these.

### The UI answers on this computer only

**Docker Compose** now publishes the UI on `127.0.0.1` only. If you open it
from another machine, it stops answering there after the upgrade. Choose a
row of the table in
[Security and network access](security.md); the shortest way back to the old
behaviour is `MRTK_BIND=0.0.0.0` in `.env`, with an access token.

**`docker run -p 8080:8000`** is not changed: the port is still open on every
interface. Change it to `-p 127.0.0.1:8080:8000` unless that is what you
want.

`MRTK_AUTH_TOKEN` is new and optional. Left unset, the UI asks for no sign-in,
as before.

### Presets

- **Your own presets now load.** A preset you saved in v0.4.x held the form's
  internal state, and loading it gave the default settings instead of yours.
  v0.5.0 reads those files correctly. Load each one, check it, and save it
  again: it is then written as MRTKLIB TOML, like an exported configuration.
- Presets are in `/workspace/presets/realtime/` and
  `/workspace/presets/post/`. A preset saved by v0.5.0 is a TOML file that
  `mrtk` reads as it is.

### Imported TOML keeps every key

A TOML you import may hold keys the form has no field for. v0.4.x dropped
them; v0.5.0 keeps them, and they now reach `mrtk` too, in a run, an export
and a preset. The TOML Preview lists them in a block of their own. If an old
configuration of yours carries keys you no longer want, remove them from the
file and import it again.

Two things are never kept: the `[streams]` table (Real-time writes it from the
form), and, in Real-time, `[console] passwd`.

### Results that can change

These were bugs, so a result can differ from what v0.4.x gave for the same
configuration:

- **Time range in Post-processing and the RINEX Converter.** In v0.4.x the
  start time of day and the end of Time Start / Time End were ignored, so the
  whole file was processed. v0.5.0 applies them. A start or end set but
  forgotten in a saved configuration now limits the run.
- **Real-time base position averaging.** The base station's **Max Avg
  Epochs** and **Init Reset** never reached `mrtk run`, which always averaged
  without limit. v0.5.0 passes them, so check them before a run.

### MRTKLIB 0.7.18 and 0.7.19

The image moves from MRTKLIB 0.7.17 to 0.7.19. The upgrade notes of
[0.7.18](https://h-shiono.github.io/MRTKLIB/releases/release-notes-v0.7.18/)
and [0.7.19](https://h-shiono.github.io/MRTKLIB/releases/release-notes-v0.7.19/)
list what changes; for the UI, these matter.

From 0.7.19:

- **CLAS in Real-time:** `mrtk run` now sets up the observation slots as
  `mrtk post` does, so Galileo runs on E1 + E5a and, where L2 is listed, QZSS
  on L1 + L2. Real-time CLAS results move to the Post-processing values; some
  get better, some worse.
- **GPS frequency / QZS frequency** (Corrections section): the new default
  `auto` picks the pair from the signals list: `l1+l5` when it has L5 but not
  L2, `l1` when it has L1 only, else L2 as before. An imported TOML without
  the keys gets `auto`. A saved configuration or preset keeps the value it
  has, usually `l1+l2`, so with a receiver that has L5 but no L2 (DATAGNSS
  MA-10P, for example) set `auto` or `l1+l5`.
- **Kinematic RTK:** relative modes start from the broadcast ionosphere model;
  GLONASS AR `off` now keeps GLONASS out of AR (it acted like `on`); the hold
  variance from the form is now used in RTK. RTK results change.
- **Post-processing:** the signals list now takes precedence over the PPP
  signal selection.
- **PPP:** with Satellite Antenna on, the satellite PCV is applied, and
  uncombined IGS PPP uses a PCO per frequency. PPP results change.
- **Galileo HAS:** Galileo satellites are used again, so HAS results change.
- **Kalman filter:** outputs move slightly (under 1 cm) and Post-processing
  takes somewhat longer.
- **RINEX Converter:** Galileo E5a+b I is written as `C8I` / `L8I` (was
  `C8L`).
- **New MRTKLIB keys without a form field:** `[rejection] code_innovation`
  and `[kalman_filter.measurement_error] semicodeless_code_factor`. A TOML
  that sets them keeps them on export and in presets.

From 0.7.18:

- **CLAS VRS-RTK frequencies** (GPS frequency / QZS frequency in the CLAS
  PPP-RTK/VRS section): the GPS setting no longer applies to QZS; set QZS
  frequency for it. `l1+l2+l5` now uses the third frequency, and `l1+l5` runs
  a satellite without L5 on L1 alone (`l1+l5(l2)` keeps the L2 fallback).
- **SNR mask on CLAS:** on the CLAS PPP-RTK and VRS paths the mask now rejects
  satellites, so a configuration that sets one there sees fewer of them.
- **CLAS L6D files in Post-processing:** with more than two files, two files
  of one pattern, or `l6_merge = 0` with two or more, the channels are built
  from the file contents. Files that were ignored before are now used.
- **CLAS to RTCM3:** the observations `cssr2rtcm3` builds now include GPS
  and QZS L5 where the corrections carry them, so the RTCM3 sent to the
  receiver has more signals than before. Check the receiver's RTK solution
  after the upgrade.
- **RINEX from RTCM3 MSM** (RINEX Converter): the half-cycle indicator is
  written as LLI 2 / 3 instead of 3 / 4.

### What else is new

- The configuration is read-only while its run is going, in Real-time and
  Post-processing; loading a preset, importing and the Config Assistant are
  unavailable until it ends. In Streams, a running stream's input and outputs are locked.
- **Stop** in Post-processing now ends `mrtk post`; the output written so far
  stays and is incomplete. Only one Post-processing run goes at a time.
- The header shows what runs on each screen, and `API: LOST` when the browser
  has lost the server.
- Options that only `mrtk post` or only `mrtk run` reads are disabled in the
  other mode.

The [Changelog](../releases/changelog.md) has the full list.
