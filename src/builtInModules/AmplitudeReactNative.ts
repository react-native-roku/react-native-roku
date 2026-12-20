import { amplitudeNative } from "../services/amplitudeNative";

/** Roku's AmplitudeReactNative, registered by the build when @amplitude/analytics-react-native is installed. */
export default function create(): object {
  return amplitudeNative;
}
