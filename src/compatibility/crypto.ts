import { RokuHostError } from "../scene/sceneGraph.types";

function unavailableAes(): never {
  throw new RokuHostError("C21_CIPHER", "The Expo AES interface is unavailable on Roku.");
}

export const AESKeySize = /* @__PURE__ */ Object.freeze({ AES128: 128, AES192: 192, AES256: 256 });

export class AESEncryptionKey {
  constructor(..._args: unknown[]) {
    unavailableAes();
  }
  static async generate(..._args: unknown[]): Promise<never> {
    return unavailableAes();
  }
  static async import(..._args: unknown[]): Promise<never> {
    return unavailableAes();
  }
}

export class AESSealedData {
  constructor(..._args: unknown[]) {
    unavailableAes();
  }
  static fromCombined(..._args: unknown[]): never {
    return unavailableAes();
  }
  static fromParts(..._args: unknown[]): never {
    return unavailableAes();
  }
}

export async function aesEncryptAsync(..._args: unknown[]): Promise<never> {
  return unavailableAes();
}

export async function aesDecryptAsync(..._args: unknown[]): Promise<never> {
  return unavailableAes();
}
