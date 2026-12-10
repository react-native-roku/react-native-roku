import { getPurchasesModule } from "../services/purchasesModule";

/** Roku's RNPurchases, registered by the build when react-native-purchases is installed. */
export default function create(): object {
  return getPurchasesModule();
}
