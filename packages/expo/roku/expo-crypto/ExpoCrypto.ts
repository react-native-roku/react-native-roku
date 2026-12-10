import * as crypto from "react-native-roku/crypto";
import { createExpoCrypto, type CryptoSource } from "./crypto.ts";

export default function createExpoCryptoModule() {
  return createExpoCrypto(crypto as unknown as CryptoSource);
}
