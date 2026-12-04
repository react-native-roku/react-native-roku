import { useCallback, useEffect, useMemo, useState } from "react";
import { requireNativeModule } from "react-native-roku/expo-modules-core";
import App from "./App";
import { soakRows, soakSeed } from "./soakData";

type FileInfo = { exists: boolean; isDirectory?: boolean; size?: number };
type TemporaryFiles = {
  readDirectoryAsync(uri: string): Promise<string[]>;
  getInfoAsync(uri: string): Promise<FileInfo>;
};

export async function countTemporaryFiles(files: TemporaryFiles) {
  const pending = ["tmp:/"];
  let count = 0;
  let bytes = 0;
  for (const directory of pending) {
    for (const name of await files.readDirectoryAsync(directory)) {
      const uri = directory + encodeURIComponent(name);
      const detail = await files.getInfoAsync(uri);
      if (!detail.exists) continue;
      if (detail.isDirectory) pending.push(uri + "/");
      else {
        if (detail.size === undefined) throw Error("Temporary file size was not reported");
        count++;
        bytes += detail.size;
      }
    }
  }
  return { count, bytes };
}

export default function SoakEntry() {
  const [cycle, setCycle] = useState(0);
  const catalog = useMemo(() => ({ cycle, rows: soakRows(cycle) }), [cycle]);
  const advance = useCallback(() => setCycle((current) => current + 1), []);
  const started = cycle > 0;
  useEffect(() => {
    console.log(`RNR_TV_SOAK_READY ${soakSeed}`);
  }, []);
  useEffect(() => {
    if (cycle) console.log(`RNR_TV_SOAK_CYCLE ${cycle} ${catalog.rows[0][0].title}`);
  }, [cycle, catalog]);
  useEffect(() => {
    if (!started) return;
    const files = requireNativeModule<TemporaryFiles>("ExponentFileSystem");
    let sequence = 0;
    let pending = false;
    let active = true;
    const timer = setInterval(() => {
      const sample = ++sequence;
      const at = Date.now();
      if (pending) {
        console.log(`RNR_TV_SOAK_TMP_ERROR ${sample} ${at} previous sample pending`);
        return;
      }
      pending = true;
      void countTemporaryFiles(files)
        .then(
          ({ count, bytes }) => {
            if (active) console.log(`RNR_TV_SOAK_TMP ${sample} ${at} ${count} ${bytes}`);
          },
          (error: unknown) => {
            if (active) console.log(`RNR_TV_SOAK_TMP_ERROR ${sample} ${at} ${String(error)}`);
          },
        )
        .finally(() => {
          pending = false;
        });
    }, 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [started]);
  return <App catalog={catalog} advanceCatalog={advance} />;
}
