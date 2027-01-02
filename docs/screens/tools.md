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
set it up on the left. The right side shows the progress of a running download,
with **Cancel**, and lists the files with their size, their status and, if one
failed, the reason. **Open folder** shows the destination.

The range goes from the start day to the end day, both included. Days are UTC,
entered as a date or as year and day of year (DoY). QZSS L6 has a file for each
hour, so its start and end also have a session, `a` (00 h) to `x` (23 h); choose
`a` to `x` for a whole day. One download takes up to 1000 files (100 for Centipede-RTK). Files that are
already in the destination are skipped, except `igs20.atx`, which **Update
igs20.atx** always fetches again.

A download runs on the server: it goes on when you open another screen or close
the browser. Cancelling it keeps the files that are complete. The list holds the
latest 300 files and is empty again after a restart of the server.

- **CORS Stations:** daily 30 s observations of reference stations. See
  [CORS Stations](#cors-stations).
- **IGS Products:** products from NASA CDDIS (needs a NASA Earthdata account),
  and the IGS antenna file `igs20.atx` (no account).
- **QZSS L6:** CLAS (L6D), and MADOCA orbit / clock (L6E, PRN 204 to 207 and
  209 to 211) and ionosphere (L6D, PRN 200 and 201).

Products from CDDIS have not been tested yet.

### CORS Stations

Choose a network first. What you enter is kept for each network.

| Network | Stations | From | Account |
|---|---|---|---|
| [Centipede-RTK](https://www.centipede-rtk.org/) | about 1600, mostly in France | 2022 | none |
| [GEONET](https://terras.gsi.go.jp/) | about 1300 in Japan | 1994 | GSI SFTP |
| [IGS](https://igs.org/), from the BKG archive | about 780 worldwide, former ones included | 1992, with gaps in the first years | none |

Check the terms of the network before you publish or pass on its data.

!!! note "GEONET"
    GSI's [terms](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html) (in
    Japanese) ask you to name GSI as the source, and to say so if you processed
    the data. They also name laws that apply to some contents.

!!! note "Centipede-RTK"
    Read its [terms and conditions](https://www.centipede-rtk.org/terms-conditions)
    before you download. Name Centipede-RTK as the source in anything you
    publish; its [RINEX files](https://docs.centipede-rtk.org/rinex.html) are
    under CC BY 4.0. Offensive military and other harmful uses are forbidden, and
    so is resale or redistribution that competes with Centipede-RTK.

    To spare its server, one download takes up to 100 files, and the archive is
    asked for one file every 9 seconds.

**Stations.** Search by ID or name and choose one or more. The lists are the
networks' own. An ID can also be typed in full, for a station that is not in the
list or if the list cannot be read. A station without data on a day is shown as
not in the archive.

An ID has 9 characters, such as `ABMF00GLP`. For GEONET it is the last four
characters of the station number, as in the file names: station 950200 is `0200`.
GEONET stations are also found by their number, and by name and prefecture in
Japanese.

**Find nearby** lists the stations by distance from a position and shows them on a
map. Set the position in one of these ways:

- Enter latitude and longitude in degrees, or paste both at once.
- **Use current location:** the browser asks you first. It works only if you opened
  the UI at `localhost` or over HTTPS. On a computer without GNSS the estimate can
  be far off, so check it on the map.
- **From observation file:** the approximate position in the header of a RINEX
  observation file (plain, `.gz`, or Hatanaka-compressed), such as your rover's.
- Click the map. A click on a station chooses it instead.

The position stays in the page: it is not saved or sent to the UI's server. The
map's background comes from OpenStreetMap, which sees the area you look at; without
it, the list still works.

- **Former stations** are in the lists too. IGS stations without recent data are
  marked; GEONET's list does not say which are closed.
- **GEONET positions** are good to about 1 km, and a few former stations have none.
  Use them to find a station, not as base station coordinates.

**Observations** stay as they are published, Hatanaka-compressed (`.crx.gz`, or
`.yyd.gz` / `.yyd.Z` for RINEX 2). Post-processing reads them as is. GSI makes
the files of a day at about 19:20 UTC of the next day.

**Navigation data** adds the broadcast ephemerides:

- **Centipede-RTK and IGS:** one file a day for all stations, from the BKG
  archive. It covers all systems, or GPS only on older days that have no RINEX 3
  file. Some days in the 1990s have none.
- **GEONET:** of each station, unpacked to one file for each system (`.yyn` GPS,
  `.yyg` GLONASS, `.yyq` QZSS, `.yyl` Galileo). With several stations, this
  repeats much of the same data.

### Credentials

Shows which accounts are set, and saves, replaces or deletes them. Accounts set
in `.netrc` or in environment variables take priority and cannot be changed
here. See [Credentials](../getting-started/credentials.md).

## AI Settings

The Anthropic API key and model for the **Config Assistant**, which writes a
Real-time or Post-processing configuration from a description. The key is
stored in `/workspace/.ai_settings.toml` and sent to `api.anthropic.com` only.
