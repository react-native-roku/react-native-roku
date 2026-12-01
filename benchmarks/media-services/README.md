# Media services qualification

Copy this fixture beside a packed runtime at `../runtime.tgz`, install its
pinned dependencies with scripts disabled, then run `npm run build`. Keep the generated lockfile with the build evidence. The
production ZIP includes a six-second locally generated audio tone and a
ChannelStore fake catalogue with one test SKU. The audio steps require
decoder observations. Checkout and restore require the fake receipt and its
configured entitlement. Sentry sends its test envelope to an in-memory
transport. Each passing step moves focus to the next control. A failure
displays the observed error and stops the journey.

The tone is a 330 Hz sine at 2% amplitude, encoded as mono MP3 at 44.1 kHz.
