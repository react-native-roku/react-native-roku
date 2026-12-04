import { useEffect } from "react";
import { Linking } from "react-native";
import App from "./App";
import { RendererShapes } from "./RendererShapes";
import { latenessReportURL, observeLateness, referenceSamplePeriodMs } from "./referenceLateness";

export default function TracedEntry() {
  useEffect(() => {
    const probe = observeLateness(Date.now);
    const timer = setInterval(probe.tick, referenceSamplePeriodMs);
    let reported = false;
    const subscription = Linking.addEventListener("url", ({ url }) => {
      if (url !== latenessReportURL || reported) return;
      reported = true;
      clearInterval(timer);
      // Send the buffered device-clock samples after the timed keys so console
      // output cannot add work to the first-open interval.
      console.log(`RNR_TV_LATENESS_BEGIN ${probe.startedAt} ${probe.samples.length}`);
      for (let i = 0; i < probe.samples.length; i += 24) {
        console.log(`RNR_TV_LATENESS_DATA ${JSON.stringify(probe.samples.slice(i, i + 24))}`);
      }
      console.log("RNR_TV_LATENESS_END");
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  return <App shapes={RendererShapes} />;
}
