import { useCallback, useEffect, useMemo, useState } from "react";
import { nativeDeviceServices } from "../../../src/react-native/environment";
import App from "../src/App";
import { soakRows, soakSeed } from "./data";

import { countTemporaryFiles } from "./temporaryFiles";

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
    const files = nativeDeviceServices().files;
    if (!files) throw Error("Temporary file sampling requires the device file service");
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
