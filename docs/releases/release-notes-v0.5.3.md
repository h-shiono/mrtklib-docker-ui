# v0.5.3

Released 2026-12-30. This patch release corrects the Septentrio receiver presets
in Streams. A mosaic set up with them alone could give no solution in Real-time.

```bash
docker pull hatognss/mrtklib-docker-ui:0.5.3
# or
docker pull ghcr.io/h-shiono/mrtklib-docker-ui:0.5.3
```

| | |
|:--|:--|
| MRTKLIB | 0.7.21 (unchanged) |

## Apply the receiver preset again

This concerns you if you set up a Septentrio receiver with a preset in
**Streams → Receiver**, in any earlier version. The receiver keeps its old output
until you apply the preset again:

1. Start the receiver's stream in **Streams** and open its **Receiver** tab.
2. Choose the same preset and press **Load**. It replaces the messages of that
   SBF stream, so check any box that you had added by hand again.
3. Press **Apply**, then **Save to boot**.

Nothing needs to be done for the BeiDou B2b preset, for u-blox receivers, or for a
receiver that outputs the SBF group `Support`.

## Fixed

- **No solution, or one that starts very late, after a Septentrio preset**: the
  presets output only the ephemerides that the receiver has decoded, and the
  receiver sends those when they change. Real-time started in between waited up to
  two hours for them. The presets now output the raw navigation messages too,
  which repeat all the time. This applies to the presets for raw observations,
  CLAS, MADOCA-PPP, Galileo HAS and SouthPAN PVS
  ([#289](https://github.com/h-shiono/mrtklib-docker-ui/pull/289)).
- **MADOCA-PPP uses GLONASS** from a Septentrio receiver. v0.5.2 made the receiver
  send the GLONASS ephemerides in a form that does not match the MADOCA
  corrections, so they had no effect. The preset now uses the raw form
  ([#289](https://github.com/h-shiono/mrtklib-docker-ui/pull/289)).

In replays of recordings from a mosaic-G5, MADOCA-PPP now starts within a minute.
With the old preset, a five-minute recording gave no solution at all. A mosaic-G5
after a factory reset reaches PPP with the preset.

## Good to know

- **The receiver sends more data.** Over a serial port, use 115200 baud or more: the
  MADOCA-PPP preset needs about 8 kB/s under an open sky, which 57600 baud cannot
  carry. USB is not affected.
- **BeiDou PPP-B2b can still take up to an hour to start.** Its corrections refer to
  an ephemeris that MRTKLIB reads only in the decoded form, and the receiver sends
  that about once an hour.

Every change is in the
[Changelog](https://github.com/h-shiono/mrtklib-docker-ui/blob/main/CHANGELOG.md#053---2026-12-30).
