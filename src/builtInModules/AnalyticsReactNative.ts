import { analyticsReactNative } from "../services/segmentNative";

/** Roku's AnalyticsReactNative, registered by the build when @segment/analytics-react-native is installed. */
export default function create(): object {
  return analyticsReactNative;
}
