import { registerCallableModule } from "../nativeRegistry";

/**
 * `react-native/Libraries/BatchedBridge/BatchedBridge`: Datadog registers a
 * callable module here. Nothing on Roku calls into JavaScript through a
 * bridge, so a registered module only gets the development warning.
 */
export default { registerCallableModule };
