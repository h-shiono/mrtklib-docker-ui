# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/), and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Streams: choose the mountpoint of an NTRIP client from the caster's source
  table, with search and sorting (#301).
- Tools → Credentials: a page for the download accounts. Saved ones can be
  replaced or deleted, and those set in `.netrc` or environment variables are
  shown as in use (#298).
- Tools → Download → CORS Stations: Centipede-RTK and IGS, next to GEONET. They
  need no account. In all three, stations are found by ID or name in the
  network's own list, several at once, and navigation data is optional (#299).
- CORS Stations → Find nearby: the stations by distance and on a map, from a
  position you enter, click, take from the browser's location or read from an
  observation file (#299).
- Tools → Download (#298):
  - A range from a start day to an end day, each given as a date or as day of
    year, and for QZSS L6 with its session. The number of files is shown before
    the start.
  - Progress and Cancel for a running download, which now runs on the server and
    goes on without the page.
  - Open folder shows the downloaded files.

### Changed
- Tools → Download: each source (CORS Stations, IGS Products, QZSS L6) is now an
  item of the sidebar, with its form on the left and the results on the right.
  Files appear there one by one while a download runs, and the forms keep what
  was entered while another tool is open (#298).
- GEONET files are saved in `/workspace/downloads/cors/geonet` unless another
  directory is entered (was `/workspace/downloads/gsi`). Files already
  downloaded stay where they are (#299).

### Fixed
- Data Downloader:
  - GEONET (CORS Stations) could not be downloaded: it used plain FTP and a path
    that does not exist. It now uses GSI's SFTP server, with a fixed host key,
    and gets the daily 30 s observations and the navigation data from 1994 on.
    It needs GSI's SFTP account, set as `GSI_FTP_USER` / `GSI_FTP_PASSWORD`
    (`GSI_USER` / `GSI_PASSWORD` still work) (#296).
  - "Update igs20.atx" did nothing if the file was already there. It now replaces
    it, once the new one is complete (#298).
  - A failed download was reported as complete in green. The notification now
    follows the result of each file and gives the reason, which the history shows
    too (#294).
  - MADOCA files always failed: the archive names them with an upper-case session
    and a numeric PRN (`2026350A.204.l6`). The PRN list now has the satellites in
    the archive, L6E and L6D (#295).
  - The IGS product `erp` was requested under its old short name. It is now the
    weekly `IGS0OPSFIN_..._07D_01D_ERP.ERP.gz` from GPS week 2238 on (#297).
  - The IGS product `brdc` always failed with a 404. It is now fetched from
    `data/daily/` on CDDIS (#292).

## [0.5.3] - 2026-12-30

Corrected receiver presets for Septentrio. Apply them to your receiver again, see
[the release notes](docs/releases/release-notes-v0.5.3.md).

### Fixed
- Streams → Receiver: the Septentrio presets now also output the raw navigation
  messages (GPSRawCA, GALRawINAV, ...). They only had the decoded ephemerides,
  which the receiver sends when they change, so Real-time could wait up to two
  hours for them and gave no solution, first seen with MADOCA-PPP on a mosaic-G5
  after a factory reset. Affects raw observations, CLAS, MADOCA-PPP, Galileo HAS
  and SouthPAN PVS. GLONASS comes in the raw form only (GLORawCA, no longer
  GLONav): MADOCA-PPP did not use GLONASS with GLONav. **Load the preset again,
  Apply and Save to boot** on a receiver that was set up with an earlier version.

## [0.5.2] - 2026-12-29

MRTKLIB 0.7.21, corrected MADOCA-PPP and CLAS presets, and Real-time input from
the Quectel LG290P and the DATAGNSS MA-10P. What to check when you upgrade is in
[the release notes](docs/releases/release-notes-v0.5.2.md).

### Added
- Real-time: input format **Quectel QGC (LG290P)** (#268). One serial port gives
  observations and MADOCA L6E or Galileo HAS corrections.
- Real-time: input format **DATAGNSS DGS (L6)** for the QZS-6C module of the
  MA-10P (#247).
- [Real-time with open correction services](docs/guides/realtime-services.md)
  says what to connect for both receivers, and which preset setting to change.
- RINEX Converter: receiver format **Quectel QGC (LG290P)** (#268).
- Configuration: fields for the Doppler cycle slip threshold (#231), and for two
  keys of MRTKLIB 0.7.19 (#248): **Code Innov Thr** (DGPS and RTK;
  empty is not the same as 0) and **Semi-codeless** (PPP). A value
  from an imported TOML now shows in the form.
- Streams: a whole NTRIP path pasted into **Host** is split into the separate
  fields (#265, #270, contributed by @yasunorioi). A path with a user or a
  password replaces both, so the old password is not sent to the new caster.

### Changed
- The form starts with positioning mode *Single* instead of *Kinematic*, as
  MRTKLIB does, so Post-processing needs no base station file to begin with. A
  TOML without a mode is read as *Single* too. The settings your browser
  remembers and your presets keep their mode.
- MRTKLIB 0.7.19 → 0.7.21 (#267). Some results change; see
  [the upgrade notes](docs/deployment/upgrade.md#upgrading-to-v052).
- **AR Significance Level** defaults to `5%` instead of `0.1%` (#267). MRTKLIB
  used 5 % for `0.1%` in CLAS PPP-RTK and now applies the value as written. An
  existing configuration with `0.1%` is converted when it is read, except for
  VRS-RTK.
- **Satellite Ephemeris** offers only the values that match the correction
  source and changes with it (#267). MRTKLIB now refuses the other pairs. An
  existing configuration is corrected when it is read.
- The same thing looks the same on every screen (#204):
  - The status bar shows the Real-time solution only while there is one, and only
    on the other screens.
  - Post-processing says "No output yet" until the first run ends, instead of
    "Waiting for output" next to "File not found". Every empty view uses the same
    text style.
  - Post-processing shows the quality of a run as a dot and a word, like
    Real-time.
  - Data Downloader, Time Converter and AI Settings use the form layout of the
    other screens.
  - Smaller fixes: checkboxes no longer look like radio buttons, the AR section
    does not scroll sideways at 1280 px, and tabs, status badges and the
    CLAS to RTCM3 Start button have one size.
- The app and the documentation site show the MRTKLIB logo in the header and as
  the browser tab icon.
- Development: the frontend states the Node.js versions it needs (#277,
  contributed by @yasunorioi).

### Removed
- The **Excl QZS Ref** switch (#267). MRTKLIB dropped the key, which never had
  an effect.

### Fixed
- A new PPP configuration runs with the form's defaults (#274). Picking a PPP
  mode gives **Ionosphere** *Iono-Free LC* and **AR Mode** *OFF* if both still
  have their default; `mrtk` refused the defaults. Leaving PPP gives the
  defaults back.
- The form says so when `mrtk` would refuse the settings for the correction
  source, and what to change (#274).
- A TOML without `correction` is read as MRTKLIB reads it (#267): IGS products
  only with a precise ephemeris, otherwise MADOCA. It was always taken as IGS.
- Real-time shows an `[ERROR]` line when `mrtk` refuses the configuration
  (#267), and no longer reports it as started (#274). The run stays open then,
  without computing anything.
- RINEX Converter: with a trace level set, the trace file is written to
  `/workspace/rtlog/convbin/convbin.trace`, and the log says so (#267).
- Real-time: the bundled preset **QZSS MADOCA (PPP-Kinematic)** resolves the
  ambiguities of Galileo, QZSS and BeiDou too (#269). It did so for GPS only,
  so it fixed late or not at all. A preset you saved from it keeps the old
  value: load the bundled preset again, or check all four constellations
  under **PPP-AR Systems**.
- Real-time: the bundled preset **QZSS CLAS (PPP-RTK)** uses QZSS L2 from
  Septentrio receivers, and no longer names a Trimble receiver (#269).
- Streams: the Septentrio receiver preset **MADOCA-PPP (QZSS L6E)** also outputs
  the GLONASS and BeiDou ephemerides (`GLONav`, `BDSNav`). The Real-time preset
  uses both constellations, but the receiver did not send their ephemerides.
  Apply the preset again and save it to boot to add them.
- Strings in the generated TOML are escaped (#263). A `"` or `\` in an NTRIP
  password or another text option made the file invalid, and `mrtk run` then
  ran with its defaults and ignored every setting. The TOML Preview shows the
  same escapes.
- Streams: a `%` in an NTRIP user name or password reaches the caster as entered
  (#265, contributed by @yasunorioi). `mrtk` decoded sequences such as `%41`.
- A satellite number for SBAS that is not a number no longer makes the
  generated TOML invalid (#263).
- Real-time shows an `[ERROR]` line when `mrtk` cannot read the generated
  configuration (#263).
- Clicking the option that is already selected no longer changes a field (#282).
  It emptied **Type** and **Format** in Real-time, where Start then failed, and
  **Type** in Streams. Some fields of the RINEX Converter and the Data
  Downloader went back to their default.
- A request the server refuses as invalid shows the field and the reason
  instead of `[object Object]` (#282).

## [0.5.1] - 2026-12-23

No configuration change is needed to upgrade from 0.5.0.

**NTRIP passwords could appear in clear text** in v0.5.0 and earlier: in the
relay API's responses if the user name is an e-mail address or the password
contains `@`, and in logs if the password contains a space. If that applies to
you and you shared a log or an API response, change the password; see
[the release notes](docs/releases/release-notes-v0.5.1.md).

### Added
- Streams: **NTRIP Server** and **NTRIP Caster** outputs (#255, contributed by
  @yasunorioi), to push a stream to a caster or to serve it to NTRIP clients.
- Streams: separate Host / Port / Mountpoint / User / Password fields for the
  NTRIP types instead of one path (#256, #257, contributed by @yasunorioi). The
  password has a show / hide button, and the fields start empty.

### Fixed
- The relay API returned the NTRIP password in clear text when the user name
  is an e-mail address, and part of it when it contains `@` (#258).
- An NTRIP password with a space was not masked in the console log (the start
  line, and the configuration that Real-time prints), in the `path=` lines of
  `mrtk` errors and the trace view, and in the Monitor's input path (#259).
- An NTRIP Server password (`:passwd@`, no user name) is masked in logs and in
  the path field (#255, contributed by @yasunorioi).
- Streams: a password restored as `***` after a page reload shows as an empty
  field to fill in again, and cannot be sent as part of a new one (#257,
  contributed by @yasunorioi).
- Streams: "Target in use, writing to …" was logged for any output with a
  password; it now appears for renumbered files only.

## [0.5.0] - 2026-12-02

First release without the `-alpha` suffix. The Docker image is also
tagged `latest` and `0.5` from this release on.


**Upgrade note: with Docker Compose the UI now answers on this computer
only.** The port is published on `127.0.0.1:8080` instead of every network
interface. If you open the UI from another machine, set `MRTK_BIND=0.0.0.0`
in `.env`, and set `MRTK_AUTH_TOKEN` with it, or use an SSH tunnel or a
reverse proxy; see [docs/deployment/security.md](docs/deployment/security.md). A container
started with `docker run -p 8080:8000` is not changed by the upgrade and
stays open on every interface; `-p 127.0.0.1:8080:8000` limits it.

### Added
- CLAS to RTCM3 takes a **Browser serial** input (#250): the browser opens
  the receiver port on its own computer, sends the SBF to the pipeline and
  writes the RTCM3 back to the port. The pipeline runs while the tab is open
  and stops as a whole when it closes.
- GPS / QZS frequency `auto` (#246), MRTKLIB v0.7.19's default: the pair
  comes from the signals list (`l1+l5` for L5 without L2). New configurations
  and imported TOML without the keys use it; saved ones keep their value.
- Optional access token (#86): with `MRTK_AUTH_TOKEN` set, every API and
  WebSocket route needs it. The UI shows a sign-in screen once per browser
  (session cookie, 30 days) and a Sign out button in the header; scripts send
  `Authorization: Bearer <token>`. `/api/health` stays open for the
  container health check. Unset, the UI works as before, with no sign-in.
- `docs/deployment/security.md`: who can reach the UI in each setup, the access
  token, SSH tunnel, HTTPS behind a reverse proxy (Caddy example), and the
  threat model.
- `docs/reference/config-coverage.md` (#90): every TOML key the UI writes, the field
  behind it, whether the form has a control for it, and which keys only one
  of `mrtk post` / `mrtk run` reads. `scripts/gen_config_coverage.py`
  regenerates it from the code and the MRTKLIB source.
- Documentation site (#95) at <https://h-shiono.github.io/mrtklib-docker-ui/>
  (MkDocs Material, built from `docs/` and published on every push to
  `main`): install, data, serial devices, credentials, one page per screen,
  security, bundled files, releases. The README now covers the
  install and links there; development notes moved to `CONTRIBUTING.md`.
  Also an upgrade guide (presets, imported TOML keys, results that change,
  the MRTKLIB version policy) and the supported receivers and correction
  services, with what has been checked on real hardware, and three task
  guides (real-time with open correction services, receiver configuration
  and stream serving, evaluating a post-processing result).
- Header status (#202): the API state is checked every 5 s (`API: LOST` when
  the server stops answering), and a dot beside each screen shows a process
  starting, running or stopping there. Real-time start / stop failures, an
  abnormal exit and a Post-processing failure show their cause on the screen.
- Post-processing **Stop** ends `mrtk post` on the server (#234); before, it
  only reset the page while the run went on. The output written so far stays.
  A second run is refused while one is going, and a reloaded page follows the
  running one.
- Imported TOML keeps the keys the form has no field for (#230). They reach
  export, presets and the TOML passed to `mrtk`, and the TOML Preview lists
  them. `[streams]` is never kept, and Real-time drops `[console] passwd`.

### Changed
- MRTKLIB pinned to v0.7.19 (#239), from 0.7.17. New TOML keys
  `[rejection] code_innovation` and `[kalman_filter.measurement_error]
  semicodeless_code_factor` have no form field but survive import → export;
  the `.conf` import reads them and `pos2-rejphase`. Results change: CLAS in
  Real-time (same observation slots as Post-processing), VRS-RTK frequency
  selection per system, the SNR mask on the CLAS paths, kinematic RTK, PPP
  satellite antenna, Galileo HAS, and GPS / QZS L5 in the RTCM3 from CLAS to
  RTCM3. `docs/deployment/upgrade.md` lists what to check.
- Settings are read-only while their process runs (#203): the Real-time and
  Post-processing configuration (preset load, import and the Config
  Assistant too), and a running stream's input and outputs in Streams.
- User presets are saved as MRTKLIB TOML, the `export-conf` output (#230).
- `docker-compose.yml` publishes the port on `${MRTK_BIND:-127.0.0.1}`
  (#86). The README's `docker run` example uses `-p 127.0.0.1:8080:8000`.
- The server log says at startup whether an access token is in use.
- Options that only one of `mrtk post` / `mrtk run` reads are disabled in the
  other mode, with a note (#90). Post-processing only: Filter Type, EOP,
  Station Position File, Trace File, output Options, Static Solution and the
  RINEX options. Real-time only: base Max Avg Epochs and Init Reset, Temp
  Directory and Command Files. The Server section is shown in Real-time only.

### Fixed
- A user preset loaded as the default settings (#230): Save wrote the form's
  internal state, which Load did not read. Those older files now load as
  saved; save them again to write them as TOML.
- Post Processing deleted an uncompressed file under `/workspace` that sat
  next to the compressed input (#223). Running `X.26o.gz` (or `X.26d`,
  `X.crx`) made `mrtk` write `X.26o` beside it, overwriting the user's own
  copy, and remove it afterwards, so the next run on `X.26o` failed with
  "Rover observation file not found". Compressed inputs are now staged in a
  temporary directory wherever they are, as they already were on `/data`.
- Real-time: the base station's Max Avg Epochs and Init Reset never reached
  `mrtk run` (#90); it always used 0 (average without limit) and off. They
  apply when the base position is the average of single solutions. A value
  set before this release now takes effect, so check them before a run.
- Time Range in Post Processing and the RINEX Converter (#224). The start,
  end and RTCM reference times were passed to `mrtk` as one argument each,
  but `mrtk` reads the date and the time as two. With start and end set,
  the start's time of day and the end were ignored: a one-day file was
  processed from 00:00 to its last epoch. With only one of them set, Post
  Processing lost the rover file, wrote no solution and still reported
  success. A malformed time is now refused before the job starts, and a
  ticked Time Start / End with no date means not set.

## [0.4.9-alpha] - 2026-11-20

No configuration change is needed to upgrade from 0.4.8-alpha. Stream Relay
is now **Streams** and Stream Monitor **Monitor**; saved streams, presets and
URLs keep working.

### Added
- Receiver configuration on the Streams page (#136): a stream's **Receiver**
  tab configures the receiver behind it, through the stream that already
  reads it (a serial or TCP input, or Browser serial).
  - Septentrio mosaic-X5 / mosaic-CLAS / mosaic-G5: SBF output like
    RxControl's SBF Output dialog, presets for raw observations, CLAS L6D,
    MADOCA L6E, Galileo HAS, BeiDou B2b and SouthPAN PVS (with the signal
    tracking they need), ports and tracking, and Save to the boot
    configuration.
  - u-blox ZED-F9P / NEO-D9C: message output like u-center's message view
    (UBX-CFG-VALGET / CFG-VALSET), presets for raw observations, CLAS, MADOCA
    and CLAS + MADOCA, ports, rates and signals, and Save to BBR and flash.
    On a NEO-D9C the QZSS L6 channels (satellite, L6D / L6E) and the
    Reed-Solomon decoder are set there too.
  - The receiver model is selected from what the receiver reports, and the
    u-blox preset port defaults to the port the stream is connected to
    (UBX-MON-COMMS).
  - Changes are applied to the receiver's running configuration and read
    back; check the result in the Messages tab.
- Streams: for the selected stream, **Messages** (every message type it
  carries and the latest frames of one), **Console** (any command and the
  receiver's replies) and **Log** tabs. Each relay gets a hidden TCP Server
  output for this; with four outputs it shares a TCP Server output, or the
  Messages and Receiver tabs say there is no room.
- **Browser serial** input in Streams and the Monitor (Chrome or Edge, page
  on `localhost` or https): the browser opens a receiver plugged into the
  computer it runs on, so Docker needs no USB access (`usbipd` on Windows,
  a host relay on macOS).
- CLAS to RTCM3: a **Messages** tab with what the receiver sends through the
  pipeline.

### Changed
- Stream Relay is renamed **Streams** and Stream Monitor **Monitor** in the
  header; both pages work as before. The Monitor's input type for a running
  stream is now called "Streams".

## [0.4.8-alpha] - 2026-11-10

No configuration change is needed to upgrade from 0.4.7-alpha. Two things
move:

- **Stream Monitor no longer saves a raw log.** Save the stream in Stream
  Relay (a File output, restart-safe) with a `tcpsvr://:PORT` output as well,
  and pick that relay in the Stream Monitor under the input type
  **Stream Relay**.
- **CLAS Pipeline is now CLAS to RTCM3.** "Record raw SBF" is a File output
  in its Outputs list, and the serial baud rate is part of the input path
  (`ttyACM0:115200`). Its position plot moved to the Stream Monitor
  (`CLAS to RTCM3 · :9870`).

### Added
- A Stream Relay stream can have no outputs, to check that its input
  receives: the console shows the byte count and the data is not kept.
- Stream Relay file outputs are restart-safe, as Real-time files already
  were: if the file exists, or another running relay writes it, the relay
  writes to `_2`, `_3`, … instead of overwriting it, and says so in its log.
- Stream Monitor input type **Stream Relay**: pick a running relay's TCP
  Server output by its name instead of typing `127.0.0.1:PORT`. The input
  takes one row (type, then path or relay output), like a Stream Relay input.

### Changed
- CLAS Pipeline is renamed **CLAS to RTCM3** (it converts CLAS to RTCM3 for
  the receiver's own RTK engine; "VRS" is left to MRTKLIB's own VRS-RTK
  mode). Its header matches the other screens: title, `?` (the description
  and the device passthrough note), state badge with the relay and
  cssr2rtcm3 states in its tooltip, and Start / Stop at the far right.
  "Record raw SBF" and the advanced bridge port become an Outputs list as
  in Stream Relay: the bridge to cssr2rtcm3 first (fixed, port editable),
  then files (restart-safe) or TCP servers added with +. The input is one
  row as in Stream Relay: Serial (`ttyACM0:115200`, the baud rate in the
  path) or TCP Client (`host:port`, e.g. a relay serving the receiver's
  port from another machine), instead of Serial port and Baud rate rows.
- Real-time raw logs (Rover, Base, Correction) take one row each: a switch
  and the path. File options such as `::T` (time tag) and `::S=` (swap hours)
  are typed in the path, which starts as `...::S=1`; the Time tag switch is
  gone, and the hourly swap that was added out of sight is now visible.
- Stream Monitor reads the GGA station id as the CLAS L6 source with an
  **L6** toggle beside the id in the status footer, shown once a station id
  arrives, instead of a form row every user saw. Station ID and L6 source
  are one cell. The Monitor's charts and map no longer mark L6 source
  changes; the footer shows the current source.
- Colours follow a single design policy (`DESIGN.md`). Filled buttons,
  placeholders, field outlines and off switches are readable in both themes,
  and the light theme, including the console, is usable in bright surroundings.
- A process or stream state has one colour on every screen: grey when off,
  blue when starting, green when running or finished, amber for a warning,
  red for an error (shown with an icon). Colour outside controls now only
  reports a state, so browse buttons and toolbar icons are neutral.
- Text uses one size scale on every screen. Labels and help text below 11 px
  grew to 11 px; only uppercase captions and chart tick labels stay at 10 px.
- Forms share one layout: labels on the left at the same width, every field
  and small button 30 px tall. Post-processing Input and Data Files and the
  Stream Relay streams move to it, and paths use the monospace font.
- Stream Monitor shows every stream as a card like Stream Relay, also with one
  stream, and streams are named Stream 1 and Stream 2 instead of A and B.
- Every screen fits the window and scrolls inside its columns. Charts and
  consoles fill the space, and changing a setting no longer moves the
  workspace, so the Streaming status stays on screen on a laptop.
- Real-time, Post-processing and Stream Monitor share one tab bar and toolbar
  order, with Start, Stop or Execute at the far right. Chart views are chips
  shown only on the Chart tab, so Post-processing can show 2D, ENU and Map side
  by side. The empty Fix / Float / Single bar in Post-processing is gone.
- The Real-time and Stream Monitor summary and Streaming status take far less
  height, so charts have more room, also with two streams on a laptop.
  Satellites per constellation are shown as text (`G 8/10`), and the less
  urgent status details moved to tooltips.
- Console, Solution and Trace use one log view on every screen, including
  Stream Relay, Conversion and CLAS to RTCM3: search and copy, following that
  pauses while you read, `[ERROR]` and `[WARN]` in colour, and a count on
  the Console tab for errors that arrive while another tab is open.
- Real-time: a run that ends stays on screen, dimmed and captioned "Last
  session", until the next Start. A run that dies shows `exited (code n)`
  instead of looking as if it never started, and Start no longer turns into
  Stop before the run is confirmed.
- Every configuration field now has a name for screen readers, and clicking
  a row's label focuses its field.
- ENU charts: rows are told apart by alternating background instead of lines,
  and side-by-side views are separated by space instead of a line.
- Conversion moved into Tools, as its first group (RINEX Converter, Hatanaka).
  A running conversion keeps going while another tool is open.
- Conversion: the Hatanaka and Signal Options switches sit in the field column
  at the height of the input rows, instead of in short rows under the labels.

### Removed
- CLAS to RTCM3's throughput meter and position scatter (and the SBF
  sniffer behind them): the Stream Monitor shows the receiver's position and
  messages from the same bridge, picked as `CLAS to RTCM3 · :9870` under the
  Stream Relay input type.
- Stream Monitor's raw log. Raw streams are saved in Stream Relay, as
  with RTKLIB's STRSVR and RTKPLOT: relay the input to a file and to
  `tcpsvr://:PORT`, and monitor it with the Stream Relay input type.
- The clear-log buttons in Post-processing, Stream Relay and Conversion. A new
  run starts its own log, and a cleared Stream Relay log came back on reload.

### Fixed
- Real-time: the TOML Preview showed NTRIP passwords in plain text, while the
  fields and the console mask them. It now shows `user:***@…`; Download TOML
  still writes the real value.
- Conversion: typing in a text field could blank the whole page (the event
  was read inside a state updater that React may run later).
- Observation QC: switching the SNR plot to Elevation without a NAV file could
  crash the dialog.

## [0.4.7-alpha] - 2026-11-09

No action is needed to upgrade from 0.4.6-alpha.

### Added
- Stream Monitor: two streams at once (#171). **Add Stream** adds a
  second one, with **Start All / Stop All** and a small Start/Stop per
  stream. One selector above the views chooses the stream for the
  metrics, Solution, Console, Message, Sky / SNR and Streaming status.
- Stream Monitor: **Overlay** (next to the 2D / ENU / Map chips, on by
  default, kept in the browser) draws both streams on the 2D, ENU and
  Map views to compare them. Both use the selected stream's reference,
  so a bias between them shows. **Color** switches between one colour
  per stream and solution quality, where the other stream is drawn as
  rings. The legend, ENU statistics and tooltips are per stream. Streams
  on different time systems are brought to GPST while overlaid (UTC
  + 18 s). With two streams a file is read all at once.
- Stream Monitor: **Message** tab (#136). Every message type in the
  stream with count, rate, size and age; click one to see its latest
  frames (one row per satellite and signal for navigation data), and a
  frame for its hex dump or text.
- ENU charts: **Show statistics** turns the mean / standard deviation
  chips on and off.
- 2D plot: a **Reset zoom** button shows while zoomed or panned (#45).

### Changed
- 2D plot (Result Viewer, Stream Monitor): the distance from the
  reference is shown as range rings with N/E/S/W axes, centered on the
  reference, instead of an E/N grid. Wheel zoom, drag and double-click
  reset work as before.
- ENU charts: **Symmetric about 0** is on by default. The options keep
  a fixed layout: Min / Max stay on one row and grey out under Auto.
- Stream Monitor: same layout as Real-Time, with collapsible settings
  on the left and the views on the right. The state badge sits next to
  Start/Stop, and the receive status moved to a **Streaming status**
  footer under the plots. The chart area fills the window.

## [0.4.6-alpha] - 2026-11-08

No action is needed to upgrade from 0.4.5-alpha. The Result Viewer's SBAS,
DGPS and PPP colours change (see Changed).

### Added
- CLAS PPP-RTK L6 source (#144): the Result Viewer reads the NMEA GGA
  station id that MRTKLIB writes in CLAS output (L6 PRN of each channel
  and the facility) and marks where it changes on the ENU charts, so a
  QZSS handover or facility switch lines up with fix drops. A badge next
  to the Q legend sums it up (hover for every source and when it
  started), and the map tooltip shows it per epoch. The Stream Monitor
  shows it live (an "L6 source" row) when it reads the NMEA output of a
  CLAS `mrtk run`. NMEA output only; `.pos` files do not carry it.
  Other receivers put their base station id in the same field, so it is
  read as an L6 source only for CLAS output: in the Result Viewer when
  the configuration is PPP-RTK with **CLAS NMEA Src ID** on, in the
  Stream Monitor with the **CLAS L6 source** switch (off by default,
  kept in the browser; while off, a station id shows as is).
- Sky / SNR panel (Real-Time and Stream Monitor): toggle each
  constellation on and off. The toggles show the system colours and
  satellite counts, and the choice is kept in the browser.
- Stream Monitor Sky / SNR: the band buttons show each satellite's SNR in
  that band (from the receiver's per-signal C/N0) and list only the bands
  in the stream: L1, L2 (incl. Galileo E5b and BeiDou B2I / B2b, the
  second band of L1 / L2 receivers), L5 and L6 (E6, B3). Real-Time keeps
  L1 / L2 / L5 as a filter by constellation.

### Changed
- Solution quality (Q) colours are the same in every view (#96): the
  Post-processing Result Viewer, the Real-Time and Stream Monitor
  views, the status bar and the progress badge now share one table.
  The Result Viewer's SBAS, DGPS and PPP colours change to match the
  Real-Time scatter. Q=7 (DR, dead reckoning) gets its own colour
  and label.
- Result Viewer: values a solution file does not carry are left out
  instead of plotted as 0. An NMEA GGA without the altitude or the geoid
  separation has no height (a gap in the U chart, not a height off by
  the geoid), a missing satellite count leaves a gap in the ns chart,
  and the map tooltip shows "—" for a missing height or AR ratio (NMEA
  has none).
- Map (Result Viewer, Real-Time, Stream Monitor): after you drag or zoom
  it, the map stops re-fitting to new data; a **Fit** button fits it
  and follows again.
- Stream Monitor (#96): the Chart tab shows the Post-processing Result
  Viewer's views over the live epochs: **2D**, **ENU**, **Map** and
  **Sky / SNR** as chips, side by side, 2D + Sky / SNR by default (the
  choice is kept in the browser; drop Sky / SNR for a solution stream
  without satellites). They replace the Real-Time 2D scatter and time
  series there; Real-Time keeps them. Zoom and pan stay put while epochs
  arrive, and reset for a new session.
- Stream Monitor input form: same compact size as the other screens;
  the description moved behind a **?** next to the title.

### Fixed
- Conversion → RINEX Converter: a refused start (input or output path not
  allowed, a conversion already running) left the badge on
  **Converting** with no message (#123). It now shows **Failed** and the
  reason in the console.
- Bundled Real-Time preset **QZSS MADOCA (PPP-Kinematic)**: sets
  `bds2_sats = ["C09", "C10"]` (BDS-2 IGSO after the 2026-04 BeiDou PRN
  reassignment), as MRTKLIB's own MADOCA real-time sample does (#143).
- Stream Monitor: a **File** input showed "no data" (#161). `mrtk relay`
  read the whole file before the decoder connected, so the data was
  lost. A file is now read directly, **All at once** or paced by its
  epoch times (real time, 10×, 60×), and stays on screen at the end of
  the file until Stop.
- Real-Time metrics row and status bar: SINGLE showed in the same gray
  as DGPS; it is red again.
- The quality legends of the position scatter and the Result Viewer
  showed every dot in the default blue instead of its quality colour.
- Stream Monitor sky plot tooltips: a satellite the receiver does not
  use read "Not valid" (a Real-Time-only state); it now reads "Not
  used", and "Tracked (usage not reported)" when the stream does not
  say.

## [0.4.5-alpha] - 2026-11-08

No action is needed to upgrade from 0.4.4-alpha.

### Added
- **Stream Monitor** (header, between Stream Relay and Conversion,
  #96): connect to a receiver or any GNSS stream (serial, TCP client /
  server, NTRIP client, file) through `mrtk relay` and see it decoded
  live, with the Real-Time views: position and quality, 2D scatter,
  map, sky plot and SNR, time series, a solution list and the relay
  log.
  - Decodes NMEA (GGA, RMC, ZDA, GST, GSA, GSV), Septentrio SBF
    (PVTGeodetic, MeasEpoch, ChannelStatus, SatVisibility), u-blox UBX
    (NAV-PVT, NAV-SAT) and MRTKLIB solution text (llh / xyz), mixed in
    one stream. Checksums are verified; when one stream carries several
    position sources, the receiver's own (SBF / UBX) is preferred over
    NMEA.
  - Times are shown in the stream's own time system (UTC for NMEA and
    UBX, GPST for SBF), without leap-second shifts.
  - The Stream card shows the data rate, which messages arrive, and
    how many bytes could not be decoded.
  - Optional raw log of the received bytes under `/workspace`
    (restart-safe `_2`, `_3`, ... names, as in Real-Time).
  - A reloaded page reattaches to the running session.

### Changed
- The **Stream Server** header button is now **Stream Relay** (it runs
  `mrtk relay`), and its first tab **Multi-Stream** (was Multi-Stream
  Relay). Nothing else changes.

### Fixed
- Development only: `npm run dev` now proxies the WebSockets under
  `/api`, so the Real-Time page receives status and positions in dev
  mode. The Docker image was not affected.

## [0.4.4-alpha] - 2026-11-07

No action is needed to upgrade from 0.4.3-alpha.

### Added
- Post Processing / Real-Time: correction source **SouthPAN PVS**
  (`southpan-pvs`, MRTKLIB v0.7.17) for PPP modes. **BeiDou PPP-B2b**
  (`bds-b2b`) is no longer marked reserved (works since MRTKLIB v0.7.16).
  The Correction help lists what each needs (satellite ephemeris,
  frequencies, AR, signals, correction file).
- BeiDou PRN reassignment options: **BDS-2 Sats** (`bds2_sats`) and
  **BDS-3 GEO Sats** (`bds_geo_sats`, PPP-B2b) under Satellite Selection,
  **BDS-3 IGSO Sats** (`bds3_igso_sats`) under AR. TOML import, export
  and legacy `.conf` conversion carry them.
- Output: **CLAS NMEA Src ID** (`clas_nmea_source_id`, PPP-RTK; on by
  default as in MRTKLIB).
- Real-Time: bundled presets **BeiDou PPP-B2b**, **Galileo HAS** and
  **SouthPAN PVS** (PPP-Kinematic, float PPP), from the MRTKLIB v0.7.17
  `mrtk run` sample configurations. Each takes one SBF rover stream.
- Tests: every bundled preset names itself on its first line and uses
  only MRTKLIB schema keys.

### Changed
- MRTKLIB pinned to v0.7.17. New TOML keys since v0.7.11: `bds2_sats`,
  `bds_geo_sats`, `bds3_igso_sats`, `clas_nmea_source_id`; none removed.
- `bds2_sats` is always written. Empty means no BDS-2 and is written as
  `[]` (MRTKLIB's default), so `mrtk` no longer warns on every run with
  BeiDou enabled. For data after 2026-04-21 set `C09 C10`; before
  2026-04-10, `C01-C18`.

## [0.4.3-alpha] - 2026-10-19

No action is needed to upgrade from 0.4.2-alpha.

### Fixed
- Post Processing / Real-Time config: clearing a number field no longer
  writes 0 to the config. A field left empty or partial goes back to the
  value it had before editing when it loses focus. Clicking the
  selected option of a dropdown again no longer clears the option (#63).

## [0.4.2-alpha] - 2026-10-13

No action is needed to upgrade from 0.4.1-alpha.

### Added
- Trace search in Real-Time and Post Processing: highlight matches,
  step through every occurrence (Enter / Shift+Enter), and show only
  the matching lines. Search covers the loaded lines (#79).
- Conversion → **Hatanaka (CRX)**: compress RINEX → CRX or decompress
  CRX → RINEX with `rnx2crx` / `crx2rnx`. Options: gzip output, `-s`,
  `-e N`, overwrite. Inputs come from /workspace or /data, outputs go to
  /workspace; `.gz` inputs are decompressed on the fly (#81).
- Real-Time sky plot: hovering a satellite shows PRN, system,
  azimuth / elevation, SNR and whether it is used (#77).

### Changed
- Post Processing ENU charts: panels separated by bands and rules,
  axis lines and labels (E / N / U / ns), time labels on the bottom
  chart only, zoom-aware time ticks (seconds, dates at day changes, laid
  out in UTC), fixed decimals on the value axis, IBM Plex Mono, mean / σ
  of the visible data per panel, and a "Symmetric about 0" option for
  the auto Y range (#78).
- Real-Time sky plot: larger satellite markers and PRN labels; the plot
  grows with the panel (up to 440 px) (#127).

### Fixed
- Real-Time: the satellites counted as "used" (metrics row and sky
  plot) now match the solution's satellite count shown in the chart. It
  is the L1 count while the RTK / PPP filter produced the solution and
  the single-point count otherwise (#120).
- Conversion: two quick starts can no longer launch two conversions,
  and stopping a RINEX Converter run no longer ends with "failed".

## [0.4.1-alpha] - 2026-10-13

No action is needed to upgrade from 0.4.0-alpha.

### Added
- Docker image: `crx2rnx` / `rnx2crx` (RNXCMP 4.2.0, Geospatial
  Information Authority of Japan), so Hatanaka-compressed RINEX inputs
  (`.crx`, `.??d`, `.crx.gz`) work in Post Processing. License and
  citation in README → License (#71).
- `/api/mrtklib/version` lists the `l6extract` subcommand (#75).
- `/api/files/read?from_end=true` returns the last lines of a file (#73).

### Changed
- Correction provider "Galileo HAS (reserved)" is now "Galileo HAS (E6B
  SSR)": MRTKLIB 0.7.11 implements it. Its help text notes that
  igs-rts / gal-has need `satellite_ephemeris = brdc+ssrapc | brdc+ssrcom`
  (#75).
- Data Downloader: default dates are in the past (UTC): today−1 for QZSS
  L6 and GSI CORS, today−14 for IGS products (#74).
- CLAS Pipeline docs (README, `.env.example`, `docker-compose.yml`)
  describe the single bidirectional serial port it uses: SBF/L6 out of
  the receiver and RTCM3 back in on the same port. `CLAS_INPUT_DEVICE` is
  the only variable; `CLAS_OUTPUT_DEVICE` is gone (#37).

### Fixed
- Real-Time Trace / Console / Solution: the view no longer moves while
  you scroll up to read; a "Jump to latest" button returns to the live
  end (#72).
- Post Processing Trace shows the end of the trace file instead of its
  first 5000 lines, with a "last N of M lines" note and a Download link
  for long files (#73).
- Data Downloader (#74):
  - IGS products (CDDIS) could never download: Earthdata credentials
    were dropped on the redirect to `urs.earthdata.nasa.gov`, which then
    returned its login page. Credentials are now sent to that host.
  - An HTML page is no longer saved as a data file (`.gz`).
  - GSI CORS downloads no longer freeze the server (Real-Time and Stream
    Server sessions included) while they run, and report only the
    station-day's size.
  - Downloads stream to disk and a failed transfer leaves no partial file.

## [0.4.0-alpha] - 2026-10-12

### Upgrade notes
- Upgrading from 0.3.1 or earlier: also read the 0.3.2-alpha upgrade notes
  below (non-root container with `PUID:PGID`, `.netrc` location, rtkrcv
  working directory).
- QC Preview is paused (see Changed); the button is greyed out.
- Week/TOW `.pos` files display 18 s later than before (see Changed).
- `uv.lock` is now tracked; Docker builds with `uv sync --frozen` and CI
  with `uv sync --locked`. After changing dependencies in
  `pyproject.toml`, run `uv lock` and commit `uv.lock`.
- The `INSTALL_QC` build argument and the `qc` extra are gone (see
  Removed). An existing `INSTALL_QC` in `.env` is ignored.

### Added
- Post Processing: **PPP-AR Systems** control
  (`[ambiguity_resolution].systems`: GPS / Galileo / QZSS / BeiDou) and
  **Max Sol Std** control (`[output].max_solution_std`).
- Result Viewer: notice when the chart shows only the head of a file,
  or when an NMEA log carries no date.

### Changed
- QC Preview is disabled (greyed out; `/api/obs-qc/analyze` returns
  503) until it is rebuilt on MRTKLIB QC.
- Result Viewer: solution times stay in the file's time system (GPST /
  UTC / JST from the header; UTC for NMEA) and the map tooltip shows
  it. Week/TOW files are no longer shifted by a fixed 18 s, so they
  display 18 s later than before (now matching calendar output).
- Result Viewer: ENU charts resize and take new data in place; the
  shared zoom survives resizes and reference changes.
- Post Processing: only the 20 most recently finished jobs are kept for
  `/status`; the status poll stops with a warning on 404.

### Removed
- cssrlib / numba / numpy and python-socketio dependencies (~375 MB of
  QC stack in the image).

### Fixed
- TOML import keeps `max_solution_std`, `ura_ratio` and
  `slip_detection.doppler` (they were reset on import).
- `[ambiguity_resolution].systems` is written to the generated TOML
  (Post Processing and Real-Time); it was dropped, so MRTKLIB always
  used its default (GPS only) for PPP-AR.
- File previews read at most 16 MB, off the event loop (large files no
  longer stall the server or exhaust memory).
- NMEA logs without RMC (GGA only, or GGA before the first RMC) show
  positions; dates come from RMC / ZDA, the file name, or 1970-01-01.
- `mrtk post` output is always drained, so a run without log callbacks
  cannot hang.
- Real-Time: the console is no longer sent a guessed `admin` password.
- Map (Real-Time and Result Viewer): the dark-mode basemap showed "API KEY
  REQUIRED" tiles, because CARTO's `dark_all` now needs an API key. Dark
  mode now uses OpenStreetMap tiles darkened with a CSS filter.
- Healthcheck start period aligned to 10 s (Dockerfile and compose).

### Security
- Log masking also covers passwords containing `@` or `/`, e-mail user
  names (rtk2go), secret query parameters, secret-looking assignments
  and `Authorization` headers; the stream path input mask follows the
  same rules.

## [0.3.2-alpha] - 2026-10-11

### Upgrade notes
- The container no longer runs as root. It runs as `PUID:PGID`
  (default `1000:1000`); set both to your host IDs (`id -u` / `id -g`)
  in `.env` or with `docker run -e`. On start, files under
  `/workspace` owned by another user (e.g. root, from earlier
  versions) are chowned to `PUID:PGID`. `PUID=0` restores the old
  run-as-root behaviour.
- Mount `~/.netrc` at `/home/mrtk/.netrc`. An existing
  `/root/.netrc` mount still works: it is copied there on start.
- Real-Time: rtkrcv's relative output files (trace, solution status,
  `rtkrcv.nav`) move to `/workspace/rtlog/rtkrcv/`, and relative paths
  in a Real-Time config resolve against that directory (see Changed).

### Added
- Real-Time: the Trace sub-tab follows the rtkrcv debug trace live
  when Debug Trace is set (last 1000 lines, replayed after a page
  reload), shows the trace file path and offers a download (#53).
  At high trace levels the view streams at most 64 KB/s and marks
  skipped output; the file itself is complete.
- Real-Time: a "Streaming status" footer shows the live state of the
  Rover / Base / Correction inputs (RECEIVING, CONNECTING, STALLED,
  NO DECODE, ERROR, OFF) with bps and a readable cause such as
  "mountpoint not found" or "authentication failed". State changes
  are logged to the Console.
- Real-Time: the UI reattaches to a run that outlived the browser
  session (reload, closed tab, dropped tunnel): position, satellites,
  the last 500 log lines and 600 positions come back, and Stop works.
  A second open tab follows Start/Stop too.
- Stream Server: running relays survive a page reload or reconnect.
  They come back with their name, streams and recent log, and can be
  stopped (#52). NTRIP passwords are never sent back to the browser;
  restarting an adopted relay asks for the password again.
- CI on pull requests: backend tests, frontend build, lint of changed
  files, and an amd64 Docker build.

### Changed
- Real-Time: `mrtk run` now runs in `/workspace/rtlog/rtkrcv/`. The
  files rtkrcv writes relative to its working directory — the debug
  trace (`rtkrcv_<GPST yyyymmddhhmm>.trace`), the solution status file
  and the navigation cache `rtkrcv.nav` — now land there instead of
  the container's `/app`, so they persist and show in the file browser.
  Relative paths in a Real-Time config are resolved against this
  directory.
- Docker: the app runs as `PUID:PGID` via `gosu` (see Upgrade notes).
  The user joins `dialout` and the group of each mapped serial device
  (`ttyUSB*`, `ttyACM*`, `ttyS*`, `serial/by-id/*`); a device owned by
  group root is skipped with a warning.
- Docker: a local `docker compose build` uses the MRTKLIB version
  pinned in `.mrtklib-version` unless `MRTKLIB_BRANCH` is set (it
  used to build `main`).
- The status bar shows the MRTKLIB version reported by
  `mrtk --version` (it showed "0.0.0").
- `data/` and `tmp/` are excluded from the Docker build context.

### Removed
- The legacy `/api/process` router.

### Fixed
- Post Processing: "Rover observation file not found" for wildcard
  inputs that exist. Compressed wildcard inputs on `/data` are staged
  file by file, rover and base get separate staging directories, and
  wildcards follow `mrtk`: `*` only, file name only, case-insensitive.
  Unsupported patterns get a clear error.
- Console output from `cssr2rtcm3` and other tools no longer stalls on
  `\r`-only progress lines (#32). Lines over 64 KiB no longer stop the
  log reader (and with it the process). Processes that exit on their
  own are recorded and released, which also makes the CLAS Pipeline
  watchdog notice a dead child process.
- Real-Time: the Console and Solution panels stay scrolled to the
  latest output, also after switching tabs; scrolling up pauses
  following until you scroll back down.
- Real-Time: a mountpoint whose name contains an error word (e.g.
  `ERROR_TEST`) is no longer flagged as a stream error.
- Conversion: the command preview shows `-tr` / `-tt` and the real
  station flag `-c` (it showed `-sta`).
- WebSocket: no zombie reconnect after a panel unmounts, and no page
  re-render per log message.

### Security
- The file API (`read` / `download` / `write` / `browse`) and the
  RINEX preview refuse dotfiles, also through symlinks, so stored
  credentials cannot be read over HTTP.
- The SPA fallback route serves only files inside the static
  directory (a percent-encoded `..` could read any file).
- Conversion: input must be in `/workspace` or `/data`, outputs inside
  `/workspace`; the station ID is limited to `[A-Za-z0-9_-]`.
- Data Downloader: the destination must be inside `/workspace`;
  station, session, PRN, analysis center, year and DOY are validated.
- Stream Server: file paths in `mrtk relay` arguments must be absolute,
  with reads inside an allowed root and writes inside `/workspace`.
- Stored credentials are escaped as TOML strings and written
  atomically with mode 0600.

## [0.3.1-alpha] - 2026-10-11

### Added
- Real-Time: per-input "Save Raw" switch (Rover / Base / Correction)
  that records each input stream's raw bytes before decoding
  (`streams.log.stream1/2/3`). Hourly files, default
  `/workspace/rtlog/%Y/%n/{rovr|base|corr}_%n%H.<ext>` (GPST),
  optional time tag (`::T`) for real-time replay.
- Tests for file-stream numbering and write-path validation (`tests/`).

### Changed
- MRTKLIB pinned to v0.7.11 (no TOML schema changes since v0.7.6).
- Real-Time: the generic Log 1–3 slots are replaced by the per-input
  switches; the output list now holds Output 1/2 only.
- Real-Time: file outputs and raw logs never overwrite an existing
  file. If the target (or its `.tag`) exists, or another stream of the
  same run uses it, the run writes to `_2`, `_3`, … instead. Start is
  refused if `_2`–`_999` are all taken.

### Fixed
- Real-Time: a configured Output 2 no longer stays active but hidden
  after a page reload.
- Real-Time: raw logs saved by the old Log 1–3 editor with a non-file
  transport are sent as file logs, matching what the Save Raw switch
  shows.

### Security
- Real-Time: file-type outputs and raw logs must be absolute paths
  inside `/workspace`, checked both as written and with time keywords
  expanded (a keyword directory symlinked out of `/workspace` is
  rejected); an empty raw-log path is rejected. An empty output path
  still writes solutions to stdout (console).

## [0.3.0-alpha] - 2026-07-15

### Changed
- MRTKLIB pinned to v0.7.6 (unified `mrtk` binary). Full TOML schema
  migration (types, backend `generate_conf_file`, `configToBackend`,
  `tomlImport`, preview) with lossless round-trip.
- Positioning settings restructured into the v0.7.6 sections; dead
  v0.6.5 fields removed.
- CLAS pipeline uses a single bidirectional serial port.
- Real-Time: the former scatter view is named **2D**.
- Unified dark terminal look across all consoles; collapsible
  Config | Workspace console frame.
- RINEX Converter: `DateTimePicker` for time fields; multi-column field
  layout.

### Added
- New v0.7.6 controls (robust estimation, TDCP, SNR, PPP clock jump,
  CLAS resilience, …), GPS AR toggle, legacy `.conf` → TOML converter.
- Real-Time: real-basemap **Map** view (Leaflet) for the live track.
- Result Viewer: 2D / Map for XYZ-ECEF and NMEA-0183 outputs, not only
  LLH.
- Bundled read-only QZSS CLAS / MADOCA real-time presets.

### Fixed
- Post Processing: compressed inputs on the read-only `/data` mount are
  staged into a writable temp dir before running `mrtk`.
- Real-Time: the Stop button stays while the process is alive.
- Conversion: no duplicated output after clear + re-convert.

### Security
- Preset ids are validated to prevent path traversal.

## [0.2.1-alpha] - 2026-05-10

### Fixed
- Subprocess log reader no longer stops on lines longer than 64 KiB
  (seen with cssr2rtcm3's dump blocks): chunk-based reader, lines
  capped at 8 KiB with a `…[truncated]` marker.

## [0.2.0-alpha] - 2026-05-10

### Added
- Stream Server → **CLAS Pipeline** sub-tab: `mrtk relay` +
  `mrtk cssr2rtcm3` orchestration for SBF receivers + CLAS, with serial
  `/dev/serial/by-id` enumeration, watchdog teardown, live SBF
  PVTGeodetic position view and throughput meter.
- Bundled per-receiver cssr2rtcm3 configs; Septentrio mosaic-G5 /
  mosaic-CLAS preset; receiver-request issue template.
- Optional raw SBF recording; stream URL input (`tcpcli://`,
  `ntripcli://`) for bench testing.
- Issue / PR templates and label sync; Docker Hub description sync.

### Changed
- MRTKLIB pinned to v0.6.5.

### Fixed
- `crypto.randomUUID` polyfill so the UI works over plain HTTP (LAN,
  Tailscale).

## [0.1.3-alpha] - 2026-03-30

### Fixed
- Input file paths resolve from `/data` and `/opt/mrtklib/corrections`;
  shared path helpers and output path validation for Obs QC and
  Conversion.

## [0.1.2-alpha] - 2026-03-30

### Added
- Config Assistant: natural language → TOML generation.

### Fixed
- Defensive API response parsing.

## [0.1.1-alpha] - 2026-03-30

### Changed
- Documentation, accessibility and TOML handling improvements.

## [0.1.0-alpha] - 2026-03-28

Initial public release, built on MRTKLIB (v0.6.x).

Note: the `v0.1.0-alpha` git tag and GitHub pre-release (2026-04-20)
point to a later commit than 0.1.1–0.1.3 that adds Docker image
publishing (GHCR / Docker Hub), the `.mrtklib-version` pin (v0.6.4) and
build-time MRTKLIB branch selection.

### Added
- Post Processing (`mrtk post`): sidebar covering all MRTKLIB options,
  TOML import / export with lossless round-trip, server-side presets,
  all positioning modes (Single … PPP-AR, CLAS PPP-RTK, MADOCA, VRS-RTK).
- Real-Time (`mrtk run`): live position, fix-quality badges, position
  scatter, time series, sky plot + SNR chart, solution / trace output.
- Stream Relay (`mrtk relay`): up to 4 streams with per-stream control
  and console.
- RINEX Conversion (`mrtk convert`): convbin formats, option groups,
  command preview, RINEX preview.
- Receiver Monitor (NMEA / UBX / SBF) and Tools (GNSS Time Converter,
  Data Downloader).
- Single-container Docker deployment with `/workspace` (rw) and `/data`
  (ro) volumes; FastAPI + WebSocket backend; React 19 + TypeScript +
  Mantine v8 frontend.
