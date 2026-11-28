// `react-native-roku run --watch`: run once, then build, sideload and launch again after
// each change to the app's files, until Ctrl+C. A failed build or install is reported
// and the next change tries again.
import { watch as watchFiles } from "node:fs";
import { relative, sep } from "node:path";
import { RokuUserError } from "./errors.mjs";

/** Generated output, dependencies and tool folders never trigger a run. */
export function watchedPath(file) {
  if (!file) return false;
  const parts = String(file).split(/[\\/]/);
  if (parts.some((part) => part === "node_modules" || part === "dist" || part.startsWith(".")))
    return false;
  return !/(?:\.log|~|\.swp)$/.test(parts.at(-1));
}

export async function watchRokuRun(
  args,
  {
    root = process.cwd(),
    run,
    watch = (directory, listener) => watchFiles(directory, { recursive: true }, listener),
    stdout = process.stdout,
    signal,
    debounceMs = 300,
    ...runOptions
  },
) {
  const say = (line) => stdout.write(line + "\n");
  let running = false,
    pending = false,
    timer;
  const once = async () => {
    running = true;
    try {
      await run(args, { root, stdout, ...runOptions });
    } catch (error) {
      if (!(error instanceof RokuUserError) && !(error instanceof Error)) throw error;
      say(`Error: ${error.message}`);
    } finally {
      running = false;
    }
  };
  await once();
  if (signal?.aborted) return;
  say("Watching for changes; press Ctrl+C to stop.");
  let changed = [];
  await new Promise((resolve) => {
    const flush = async () => {
      if (running) {
        pending = true;
        return;
      }
      const files = changed;
      changed = [];
      say(
        `Changed ${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}; running again.`,
      );
      await once();
      if (pending && !signal?.aborted) {
        pending = false;
        changed = changed.length ? changed : ["files changed during the last run"];
        void flush();
      }
    };
    const watcher = watch(root, (_event, file) => {
      if (!watchedPath(file)) return;
      const name = relative(root, `${root}${sep}${file}`) || String(file);
      if (!changed.includes(name)) changed.push(name);
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), debounceMs);
    });
    const stop = () => {
      clearTimeout(timer);
      watcher.close();
      process.removeListener("SIGINT", stop);
      resolve();
    };
    if (signal) signal.addEventListener("abort", stop, { once: true });
    else process.once("SIGINT", stop);
  });
}
