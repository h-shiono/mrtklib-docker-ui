# v0.5.1

Released 2026-12-23. This patch release fixes NTRIP passwords that were shown
in clear text, and adds NTRIP Server and NTRIP Caster outputs to Streams.

```bash
docker pull hatognss/mrtklib-docker-ui:0.5.1
# or
docker pull ghcr.io/h-shiono/mrtklib-docker-ui:0.5.1
```

No configuration change is needed to upgrade from v0.5.0. MRTKLIB stays at
0.7.19.

| | |
|:--|:--|
| Contributors | @yasunorioi (#255, #256, #257) |

## Passwords shown in clear text

The UI replaces NTRIP passwords with `***` in its logs and API responses.
v0.5.0 and earlier missed these cases:

| Password or user name | Where the password appeared |
|---|---|
| The user name is an e-mail address, as on rtk2go | The relay API's responses, in full |
| The password contains `@` | The relay API's responses, in part |
| The password contains a space | Console logs, the Real-time trace view and the Monitor's input path, in full |

**If one of these applies to you**, and you shared a console log, a trace or an
API response, or other people could reach the UI without an access token,
change that password.

The trace files that `mrtk` writes under `/workspace/rtlog` are not masked, in
this release either. From trace level 3 they contain stream paths with
the password. Remove it before you share such a file.

## New

- **NTRIP Server and NTRIP Caster outputs** in
  [Streams](../screens/streams.md#multi-stream)
  ([#255](https://github.com/h-shiono/mrtklib-docker-ui/pull/255), @yasunorioi):
  push a stream to a caster, or serve it to NTRIP clients from the relay.
  A caster needs its port published, and a password if others can reach it; see
  [Security](../deployment/security.md#threat-model).
- **Separate fields for NTRIP streams** in Streams: host, port, mountpoint, user
  and password instead of one path, with a button that shows the password
  ([#256](https://github.com/h-shiono/mrtklib-docker-ui/issues/256),
  [#257](https://github.com/h-shiono/mrtklib-docker-ui/pull/257), @yasunorioi).
  They start empty.

## Fixed

- Relay API responses contained passwords, as described above
  ([#258](https://github.com/h-shiono/mrtklib-docker-ui/issues/258)).
- Logs contained passwords with a space
  ([#259](https://github.com/h-shiono/mrtklib-docker-ui/issues/259)).
- After a page reload, a running relay's password is empty in the form and has
  to be entered again before the next start. It was shown as `***`
  ([#257](https://github.com/h-shiono/mrtklib-docker-ui/pull/257), @yasunorioi).
- The log no longer says "Target in use, writing to …" for outputs that have a
  password.

Every change is in the
[Changelog](https://github.com/h-shiono/mrtklib-docker-ui/blob/main/CHANGELOG.md#051---2026-12-23).
