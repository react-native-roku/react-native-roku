import { vectorIconModule } from "../services/vectorIconModule";

/** Roku's RNVectorIcons, registered by the build when react-native-vector-icons or @react-native-vector-icons/* is installed. */
export default function create(): object {
  return vectorIconModule;
}
