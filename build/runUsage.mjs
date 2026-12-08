/** `react-native-roku run --help`, kept apart so the CLI can print it without loading the build tools. */
export const runUsage = `Usage: react-native-roku run [--device <ip>] [--profile=production|development] [--no-build] [--reboot] [--logs] [--watch]
Builds the channel, sideloads it on a Roku in developer mode, launches it and
confirms it is running.
  --device <ip>   The Roku's address. Defaults to ROKU_HOST, then "device.host"
                  in roku.config.json.
  --profile=...   Which build to install; defaults to production React.
  --no-build      Install the ZIP that an earlier build left in dist/.
  --reboot        Restart the device before sideloading, for a device that has
                  stopped starting apps.
  --logs          Keep streaming the device console (port 8085) until Ctrl+C.
  --watch         After the first run, build, sideload and launch again after
                  each change to the app's files, until Ctrl+C.
Set ROKU_DEV_PASSWORD to the developer password you chose on the Roku.`;
