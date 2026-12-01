import { EventEmitter as BaseEventEmitter } from "../nativeModules";

type Listener = (...values: unknown[]) => void;

/**
 * `react-native/Libraries/vendor/emitter/EventEmitter`: notifee and Firebase
 * build their own emitters from it. Unlike the public one, a listener may be
 * added with a `context` that becomes its `this`.
 */
export default class EventEmitter extends BaseEventEmitter {
  override addListener(eventType: string, listener: Listener, context?: unknown) {
    return super.addListener(
      eventType,
      context === undefined ? listener : (...values) => listener.apply(context, values),
    );
  }
  removeSubscription(subscription: { remove(): void }): void {
    subscription.remove();
  }
}
