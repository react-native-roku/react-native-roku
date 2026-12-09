# Media services qualification

Copy this fixture beside a packed runtime at `../runtime.tgz`, install its
pinned dependencies with scripts disabled, then run `npm run build`. Keep the generated lockfile with the build evidence. The
development ZIP includes a six-second locally generated audio tone and a
ChannelStore fake catalogue with one test SKU. The audio steps require
decoder observations. Checkout and restore require the fake receipt and its
configured entitlement. Sentry sends its test envelope to an in-memory
transport. Each passing step moves focus to the next control. A failure
displays the observed error and stops the journey.

The tone is a 330 Hz sine at 2% amplitude, encoded as mono MP3 at 44.1 kHz.

From the installed consumer directory, run `node /path/to/react-native-roku/benchmarks/media-services/host-journey.mjs` after building. It mounts the development frontend and runs the same seven focus transitions as the device queue. The host supplies an in-memory cache volume, reads the packaged ChannelStore XML receipts, and simulates decoder observations after native play, pause and seek commands. `--fault=no-progress` and `--fault=no-receipt` verify that the app stops on the failed check. Hardware playback and the actual ChannelStore fake server remain device qualifications.
