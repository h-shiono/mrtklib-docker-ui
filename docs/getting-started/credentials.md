# Credentials

The downloads in **Tools** need an account for two of their sources:

| Source | Account |
|---|---|
| IGS products | NASA Earthdata |
| CORS Stations (GEONET) | GSI SFTP |
| QZSS L6D / L6E, IGS antenna file | None |

It looks for credentials in three places, and the first one found wins:

1. **A `.netrc` file** mounted at `/home/mrtk/.netrc` (see
   `docker-compose.yml`). An existing `/root/.netrc` mount is copied there on
   start.
2. **Environment variables**, for example in `.env`:

    ```bash
    # .env
    EARTHDATA_USER=your_username    # NASA Earthdata (IGS products)
    EARTHDATA_PASSWORD=your_password
    GSI_FTP_USER=your_username      # GSI SFTP (GEONET)
    GSI_FTP_PASSWORD=your_password
    ```

    `GSI_USER` and `GSI_PASSWORD`, the names up to v0.5.3, still work.

3. **The UI**: credentials entered in **Tools → Credentials** are stored in
   `/workspace/.credentials.toml`. They can be replaced or deleted there.

The **GSI SFTP account** is separate from GSI's common login and from the
account of its download page. Register it at the
[SFTP user registration](https://terras.gsi.go.jp/ftp_guide.php) (in Japanese).

Stored credentials are not encrypted. Whoever can read `/workspace` on the
host can read them; see the
[threat model](../deployment/security.md#threat-model).
