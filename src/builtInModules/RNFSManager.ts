import { reactNativeFsModule } from "../services/reactNativeFs";

/** Roku's RNFSManager, registered by the build when react-native-fs is installed. */
export default function create(): object {
  return reactNativeFsModule;
}
