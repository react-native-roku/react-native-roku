# Notices

The authored react-native-roku implementation is distributed under the MIT
License. See [LICENSE](LICENSE). Dependencies retain their own licenses and
notices and are installed separately.

The optional MMKV adapter uses the AES-GCM implementation from
[`@noble/ciphers@1.3.0`](https://github.com/paulmillr/noble-ciphers/releases/tag/1.3.0).
The package is distributed under the MIT License and includes its copyright
and permission notice in `LICENSE`. Preserve that notice when redistributing
a generated channel that uses MMKV.

The optional English Intl bootstrap uses FormatJS and its Unicode and CLDR
data. `src/services/vendor/intlEnglish/` contains the NumberFormat 10.0.2 and
DateTimeFormat 8.0.2 polyfills, their English locale modules and the golden
time-zone data from the corresponding npm packages. The FormatJS license is
included there. `node scripts/vendor-intl-english.mjs --write` copies those files
from the pinned developer dependencies and removes the source-map references.
The starter uses Inter through its font dependency. Preserve the font
distribution notices when redistributing a generated channel with those fonts.

`src/services/vendor/portableURL.mjs` carries the standalone URL parser from
[`react-native-url-polyfill@4.0.0`](https://github.com/charpeni/react-native-url-polyfill/releases/tag/v4.0.0)
(`js/URL.js`, upstream commit `4598e480a1c7c1093a4cac24990f5dd43203c7a0`).
The local copy is formatted for this repository, omits React Native's Blob
module lookup and shares one loop for exposing URL property descriptors. The MIT
license and Nicolas Charpentier copyright are included in the file.

`src/layout/yogaAssembly.mjs` is the asm.js build of Yoga 2.0.1
(`binaries/asmjs-sync-web.js` from the `yoga-layout@2.0.1` npm package,
SHA-256 `729e2b35877e419da402bace12a1b1b574bf4b945a68ba3e5f9bc8bbe626e3d1`),
unchanged except that its UMD footer is replaced by an ES module export.
`src/layout/yogaAssembly.inlined.mjs`, which the layout code loads, is generated
from it by `scripts/derive-yoga.mjs`. The derived build inlines float-bit helper
calls and folds constant `Math.fround` calls. It declares the asm functions at
module level and replaces the embind bindings, which the layout code uses for
about sixty methods, with classes that call the asm functions behind them. The
Direct engine also tries a
second free region in the same allocator bucket and reuses intrinsic measurements
for eligible horizontal list cells. Yoga is distributed under the MIT License:

> Copyright (c) Meta Platforms, Inc. and affiliates.
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in
> all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Trademarks

ROKU is a registered trademark of Roku, Inc. in the United States and other
countries. React and React Native are trademarks of their respective owners.
This project is independent of Roku, Inc., Meta Platforms, Inc., and the React Foundation.

## Channel distribution

The builder includes THIRD-PARTY-NOTICES.txt for the renderer, its
bundled libraries and default fonts. Review that file when upgrading those
dependencies. Add any notices required by your own packages, media and fonts
before distributing a channel.
