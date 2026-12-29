# v0.5.2

Released 2026-12-29. This patch release moves to MRTKLIB 0.7.21, corrects the
bundled MADOCA-PPP and CLAS presets, and reads two more receivers in Real-time:
the Quectel LG290P and the DATAGNSS MA-10P.

```bash
docker pull hatognss/mrtklib-docker-ui:0.5.2
# or
docker pull ghcr.io/h-shiono/mrtklib-docker-ui:0.5.2
```

| | |
|:--|:--|
| MRTKLIB | 0.7.21 (from 0.7.19) |
| Contributors | @yasunorioi (#265, #270, #276, #277, #278) |

## Check after upgrading

There is no setting to change first: v0.5.2 converts your presets, imported TOML
and the settings your browser remembers when it reads them. Check these if they
apply to you:

- **You saved a preset from QZSS MADOCA (PPP-Kinematic).** It still resolves
  ambiguities for GPS only. Load the bundled preset again, or check all four
  constellations under **PPP-AR Systems** and save.
- **You run PPP with correction source `igs` and the Broadcast ephemeris.**
  MRTKLIB now refuses that pair, so the form changes it to *Precise*, which needs
  SP3 and clock files.
- **You compare results with earlier ones.** Some change with MRTKLIB 0.7.21,
  mainly for CLAS and PPP.

[Upgrading to v0.5.2](../deployment/upgrade.md#upgrading-to-v052) has the
conversions and the list of results that change.

## Presets corrected

- **QZSS MADOCA (PPP-Kinematic)** resolves the ambiguities of Galileo, QZSS and
  BeiDou too. It did so for GPS only, so it fixed late or not at all. The first
  fixes can still be metres off while the solution converges; wait until the
  position settles
  ([#269](https://github.com/h-shiono/mrtklib-docker-ui/issues/269)).
- **QZSS CLAS (PPP-RTK)** uses QZSS L2 from Septentrio receivers, and no longer
  names a Trimble receiver
  ([#269](https://github.com/h-shiono/mrtklib-docker-ui/issues/269)).
- **MADOCA-PPP (QZSS L6E)**, the Septentrio receiver preset in Streams, also
  outputs the GLONASS and BeiDou ephemerides, which the Real-time preset uses.
  Apply it to the receiver again and save it to boot
  ([#272](https://github.com/h-shiono/mrtklib-docker-ui/pull/272)).

## New

- **Quectel LG290P and DATAGNSS MA-10P in Real-time**: input formats *Quectel QGC
  (LG290P)* and *DATAGNSS DGS (L6)*. Each needs one setting changed after you load
  the bundled preset; see
  [Real-time with open correction services](../guides/realtime-services.md).
  With real receivers, the LG290P has reached PPP and the MA-10P a CLAS fix
  ([#268](https://github.com/h-shiono/mrtklib-docker-ui/issues/268),
  [#247](https://github.com/h-shiono/mrtklib-docker-ui/issues/247)).
- **RINEX Converter** reads Quectel QGC files
  ([#268](https://github.com/h-shiono/mrtklib-docker-ui/issues/268)).
- **Three more settings in the form**: the Doppler cycle slip threshold, the code
  innovation threshold (DGPS and RTK) and the semi-codeless code factor (PPP). A
  TOML could already set them
  ([#231](https://github.com/h-shiono/mrtklib-docker-ui/issues/231),
  [#248](https://github.com/h-shiono/mrtklib-docker-ui/issues/248)).
- **Paste a whole NTRIP path into Host** in Streams, and it is split into the
  separate fields
  ([#265](https://github.com/h-shiono/mrtklib-docker-ui/pull/265),
  [#270](https://github.com/h-shiono/mrtklib-docker-ui/pull/270), @yasunorioi).

## Changed

- **The form starts with positioning mode Single**, as MRTKLIB does, instead of
  Kinematic. A TOML without a mode is read as Single too. Your presets and the
  settings your browser remembers keep their mode
  ([#280](https://github.com/h-shiono/mrtklib-docker-ui/pull/280)).
- **Satellite Ephemeris** follows the correction source and offers only the values
  that MRTKLIB accepts with it
  ([#267](https://github.com/h-shiono/mrtklib-docker-ui/issues/267)).
- **AR Significance Level** defaults to 5 % instead of 0.1 %
  ([#267](https://github.com/h-shiono/mrtklib-docker-ui/issues/267)).
- **The screens look and read alike**: the Tools forms, tabs, badges and empty views
  follow one style, and the status bar shows Real-time values only while there are
  any ([#204](https://github.com/h-shiono/mrtklib-docker-ui/issues/204)).
- **Excl QZS Ref** is gone; it never had an effect
  ([#267](https://github.com/h-shiono/mrtklib-docker-ui/issues/267)).

## Fixed

- **A `"` or `\` in a password or another text option** made the configuration
  invalid, and `mrtk run` then ignored every setting and ran with its defaults
  ([#263](https://github.com/h-shiono/mrtklib-docker-ui/issues/263)).
- **A `%` in an NTRIP user name or password** in Streams could reach the caster as
  another character. Enter both as they are, without encoding them
  ([#265](https://github.com/h-shiono/mrtklib-docker-ui/pull/265), @yasunorioi).
- **Real-time says when `mrtk` refuses the configuration** or cannot read it, with
  an `[ERROR]` line in the Console
  ([#263](https://github.com/h-shiono/mrtklib-docker-ui/issues/263),
  [#267](https://github.com/h-shiono/mrtklib-docker-ui/issues/267)).
- **A new PPP configuration** starts with settings that `mrtk` accepts, and the form
  says what to change when it would refuse them
  ([#274](https://github.com/h-shiono/mrtklib-docker-ui/issues/274)).
- **Clicking the option that is already selected** emptied the field in Real-time and
  Streams, or set it back to its default in the RINEX Converter and the Data
  Downloader ([#282](https://github.com/h-shiono/mrtklib-docker-ui/issues/282)).

Every change is in the
[Changelog](https://github.com/h-shiono/mrtklib-docker-ui/blob/main/CHANGELOG.md#052---2026-12-29).
