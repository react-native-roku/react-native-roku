import { keychainModule } from "../../src/services/libraryCredentials";

/** Roku's RNKeychainManager, registered by the build when react-native-keychain is installed. */
export default function create(): object {
  return keychainModule;
}
