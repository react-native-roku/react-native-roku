import { amplitudeConnectivity } from "../services/amplitudeNative";

/** Roku's AmplitudeReactNativeConnectivity, registered by the build when @amplitude/analytics-react-native is installed. */
export default function create(): object {
  return amplitudeConnectivity;
}
