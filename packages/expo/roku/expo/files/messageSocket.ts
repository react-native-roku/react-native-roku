/**
 * Replaces expo/build/async-require/messageSocket.js with nothing.
 *
 * Why: expo's Expo.fx.js runs `require('./async-require/messageSocket')` in a
 * development build whenever `globalThis.expo` exists, and it does now (setup in
 * this package installs it). That file is the browser's development-server
 * connection: it opens a WebSocket to `window.location.host` and reloads the
 * page on a command, none of which exists on Roku, and it throws at import
 * because `window` is undefined. A production build never loads it. Nothing is
 * lost: Roku development reloads go through react-native-roku's own dev server.
 */
export {};
