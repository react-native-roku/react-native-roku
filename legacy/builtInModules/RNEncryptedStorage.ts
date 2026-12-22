import { encryptedStorageModule } from "../../src/services/libraryCredentials";

/** Roku's RNEncryptedStorage, registered by the build when react-native-encrypted-storage is installed. */
export default function create(): object {
  return encryptedStorageModule;
}
