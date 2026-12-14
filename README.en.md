# dsh-sunset-glow

A sunset/sunrise glow forecast page for the DeepSeek Harness (DSH) sidebar: will the sky burn at the next sunset or sunrise?

![A burning sunset: layered clouds lit orange above a low horizon](docs/preview.svg)

It scores each event 0-100 from four multiplied factors — high/mid cloud as the canvas, low cloud as the path for sunlight, aerosol optical depth, and rain within an hour — then applies hard caps (low cloud >= 85% caps at 15, rain >= 2 mm caps at 16, full high+mid overcast caps at 26, clear sky caps at 14).

Sunrise always points at the next sunrise that has not happened yet, and judges aerosol more leniently (AOD / 1.35) because morning inversions and a night's worth of particles inflate AOD with water vapour rather than dry haze. The interface still shows the measured value.

Data comes from the free, key-less [Open-Meteo](https://open-meteo.com/) APIs (forecast, air quality, geocoding).

## Limitations

- Gridded data (9-25 km) cannot resolve the scattered low cloud sitting on the horizon. Treat the score as "worth looking up", not "guaranteed to burn".
- This is a DSH page plugin. It lives on DSH-internal interfaces (`__ModuleLoader__`, slots, locale) and may break on a DSH upgrade. It is not a portable component.

## Install

Not published to npm. Local DSH plugins are normally kept outside the profile and linked into it:

1. Put this repository anywhere, e.g. `C:\plugins\dsh-sunset-glow`.
2. Link it into the profile's `node_modules`:

   ```powershell
   New-Item -ItemType Junction \
     -Path "$env:USERPROFILE\.dsh\profiles\<profile>\node_modules\dsh-sunset-glow" \
     -Target "C:\plugins\dsh-sunset-glow"
   ```

   On macOS / Linux, `ln -s` works too.

3. Add an insert line to that profile's `cordis.patch.yml`, following `cordis.patch.yml` here (id `dsh-sunset-glow:firecloud`, name `dsh-sunset-glow`).
4. Restart DSH.

## Tests

```bash
node selftest.mjs          # host side: scoring, cross-day sampling, settings
node selftest.mjs --net    # plus one real network round-trip
node selftest-client.mjs   # client side: renders the page against a minimal React stand-in
```

## License

MIT.
