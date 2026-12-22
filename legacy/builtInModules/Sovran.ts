import { sovranNative } from "../services/segmentNative";

/** Roku's Sovran, registered by the build when @segment/sovran-react-native is installed. */
export default function create(): object {
  return sovranNative;
}
