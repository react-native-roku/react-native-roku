# Find a failing callback

If a press completes but the screen doesn't update, start with the
first development warning. Look for a throw inside the handler or a
rejection from a promise it returned. Check any callbacks it calls,
too. A handler that starts a promise without returning it needs to
handle that rejection itself.

These [warnings](../src/host/degrade.ts) appear once per key in a
development runtime. Multiple instances of a component can share
that key. Remounting a screen doesn't reset it. Restart the app
to reproduce the first warning, or put a breakpoint in each handler.
Production builds skip this reporting. Adding one of these callback
codes to `strictFallbackCodes` won't make the reporter throw.

## Select, focus and editing

- `C07_PRESS_CALLBACK` covers [remote presses](../src/react-native/primitives.ts).
  Check `onPressIn`, `onPressOut`, `onLongPress` and `onPress` separately.
  The remote gesture can finish even if a handler failed.
- `C07_FOCUS_CALLBACK` covers [focus and blur](../src/react-native/focusEvents.ts),
  including capture handlers. Check ancestors as well as the target.
- `C07_GUIDE_INPUT_CALLBACK` comes from the [view event dispatcher](../src/react-native/viewInputEvents.ts).
  Check the handlers on the event path, including `onAccessibilityAction`
  for an accessibility action. This code alone doesn't identify a
  physical input device.
- `C07_SWITCH_CALLBACK` covers [Switch](../src/react-native/switch.ts)
  change handlers. `onValueChange` can still receive the new value if
  `onChange` throws. Check which handler updates the controlled prop.
- `C07_TEXT_INPUT_CALLBACK` covers [editor notifications](../src/react-native/textInput.ts).
  Inspect `onChangeText`, `onSubmitEditing`, `onEndEditing` and `onBlur`
  individually when saving a name.

## Dialogs and Back

- `C07_MODAL_CALLBACK` covers `onShow`, `onRequestClose` and `onDismiss`.
  [Modal](components/Modal.md) consumes Back even if the close request
  throws. Set the visibility state before starting optional work.
- `C03_ALERT_CALLBACK` is different. The [alert queue](../src/react-native/alertQueue.ts)
  has already removed the alert before invoking the action. If a save
  fails, provide another way to retry after dismissal.

## Scrolling, measurement and images

- `C05_SCROLL_CALLBACK` covers [ScrollView](../src/react-native/scrollView.ts)
  callbacks including `onScroll`, `onLayout` and `onContentSizeChange`.
  Compare the offset with the last value your handler stored.
- `C05_LIST_EDGE_CALLBACK` covers `onStartReached` and `onEndReached`.
  The [edge tracker](../src/react-native/flatListEdges.ts) has already
  recorded the content length. See [paging retries](components/FlatList.md#load-more-episodes).
- `C05_LIST_VIEWABILITY_CALLBACK` covers `onViewableItemsChanged`.
  The [viewability tracker](../src/react-native/flatListViewability.ts)
  has already updated its set of published keys.
- `C03_LAYOUT_CALLBACK` covers `onLayout` in both the
  [direct renderer](../src/direct/placements.ts) and the
  [publication step](../src/react-native/root/publication.ts).
  An unchanged rectangle can be skipped on the next commit.
- `C03_MEASUREMENT_CALLBACK` covers [ref methods](../src/react-native/nativeViewHandle.ts)
  such as `measure` and `measureInWindow`. For `measureLayout`, check
  both the success and failure callbacks.
- `C08_IMAGE_CALLBACK` has two warning keys in [Image](../src/react-native/image.ts).
  A **load** warning covers callbacks such as `onLoad`, `onError` and
  `onLoadEnd`. A **size** warning covers the callbacks passed to `getSize`
  or `getSizeWithHeaders`. Check the warning text before changing the URL.

## Animation and platform replies

- `C06_ANIMATED_CALLBACK` covers [Animated](../src/animation/legacyAnimated.ts)
  completion handlers, including the one passed to `start`. A later
  step of a sequence can still run.
- `C06_ANIMATION_CALLBACK` covers [shared values](../src/animation/sharedValue.ts).
  Check listeners and completion callbacks, including cancellation.
- `C32_LAYOUT_ANIMATION_CALLBACK` covers the completion callback of
  [LayoutAnimation](components/LayoutAnimation.md). The layout change
  itself applies immediately.
- `C32_PLATFORM_CALLBACK` covers optional [platform replies](../src/react-native/platformOnly.ts),
  including `Networking.clearCookies` and `PushNotificationIOS.checkPermissions`.
  A separate `C32_PLATFORM_API` warning can describe the fallback itself.
