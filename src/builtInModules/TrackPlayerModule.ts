import { getTrackPlayerModule } from "../media/trackPlayerModule";

/** Roku's TrackPlayerModule, registered by the build when react-native-track-player is installed. */
export default function create(): object {
  return getTrackPlayerModule();
}
