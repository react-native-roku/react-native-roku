import { encodeBase64 } from "../../services/base64";

/**
 * `react-native/Libraries/Utilities/binaryToBase64`: Firebase and others encode
 * an `ArrayBuffer` or a typed array to base64 with it.
 */
export default function binaryToBase64(data: ArrayBuffer | ArrayBufferView): string {
  if (data instanceof ArrayBuffer) return encodeBase64(new Uint8Array(data));
  if (ArrayBuffer.isView(data))
    return encodeBase64(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  throw new Error("data must be ArrayBuffer or typed array");
}
