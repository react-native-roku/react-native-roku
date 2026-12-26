# Roku component reference

These pages describe the 0.88.4 candidate. Try an example in the
[starter app](../getting-started.md#test-a-specific-archive). Put a
self-contained screen in `src/App.tsx`, set `entry` to `src/App.tsx` in
`roku.config.json` and run `pnpm typecheck`. For a component with required
props, pass those from a parent screen.

In the preview use the arrow keys, Enter and Escape for directions,
Select and Back. Repeat the sequence on a Roku to check actual device
behavior. See the [matrix](../compatibility-matrix.md) for individual
props and [examples](../examples.md) for complete screens. When a
handler fails, [look up its warning code](../callback-warnings.md).

## Remote controls

- [Pressable](Pressable.md) distinguishes focus, a tap and a hold.
- [Button](Button.md) gives a short action a focus ring.
- [TVFocusGuideView](TVFocusGuideView.md) remembers a viewer’s place in a row.
- [TouchableOpacity](TouchableOpacity.md) dims a control while it has focus.
- [TouchableHighlight](TouchableHighlight.md) puts an underlay behind one focused child.
- [TouchableWithoutFeedback](TouchableWithoutFeedback.md) lets the child draw its own focus state.
- [TouchableNativeFeedback](TouchableNativeFeedback.md) uses opacity in place of an Android ripple.

## Forms and dialogs

- [TextInput](TextInput.md) opens a keyboard dialog on Select.
- [Keyboard](Keyboard.md) distinguishes a submitted search from a confirmed dialog close.
- [Switch](Switch.md) changes a controlled setting with Select.
- [Modal](Modal.md) contains focus and handles Back in a dialog.
- [KeyboardAvoidingView](KeyboardAvoidingView.md) keeps shared form layout without shifting for the keyboard.
- [InputAccessoryView](InputAccessoryView.md) leaves keyboard accessories out of the TV layout.

## Lists and scrolling

- [FlatList](FlatList.md) windows a shelf or grid of focusable cards.
- [ScrollView](ScrollView.md) reveals focused controls within a bounded panel.
- [TVTextScrollView](TVTextScrollView.md) pages through text and releases the remote at either end.
- [VirtualizedList](VirtualizedList.md) reads a custom collection into a windowed list.
- [SectionList](SectionList.md) groups items under scrolling headers.
- [VirtualizedSectionList](VirtualizedSectionList.md) uses the same section model as SectionList.
- [RefreshControl](RefreshControl.md) needs a separate remote action for refresh.

## Layout, text and artwork

- [View](View.md) lays out and clips the pieces of a card.
- [SafeAreaView](SafeAreaView.md) uses the padding you supply.
- [Text](Text.md) fits titles and labels into a measured width.
- [Image](Image.md) loads artwork and reports bitmap readiness.
- [ImageBackground](ImageBackground.md) layers content over a poster.

## Progress, platform fallbacks and context

- [ActivityIndicator](ActivityIndicator.md) shows pending work, with optional space reserved.
- [ProgressBarAndroid](ProgressBarAndroid.md) falls back to a spinner for indeterminate work.
- [DrawerLayoutAndroid](DrawerLayoutAndroid.md) renders children without a sliding drawer.
- [StatusBar](StatusBar.md) has no visual effect in a Roku channel.
- [RootTagContext](RootTagContext.md) exposes a numeric context for integrations.

## Media and graphics

- [SceneGraphVideo](SceneGraphVideo.md) separates playback commands from observed position.
- [SceneVideoObserver](SceneVideoObserver.md) observes a single descendant video.
- [SceneGraphAudio](SceneGraphAudio.md) mounts nonvisual audio and packaged WAV effects.
- [LinearGradient](LinearGradient.md) draws a title backdrop when effects are available.
- [DynamicSvg](DynamicSvg.md) draws a measured icon from a library’s vector data.

## Animated components

- [Animated.View](Animated.View.md) moves a selection marker with an animated style.
- [Animated.Text](Animated.Text.md) fades a label when the highlighted title changes.
- [Animated.Image](Animated.Image.md) fades artwork without changing its source.
- [Animated.ScrollView](Animated.ScrollView.md) maps a scroll offset to an indicator.
- [Animated.FlatList](Animated.FlatList.md) animates a shelf while keeping card geometry stable.
- [Animated.SectionList](Animated.SectionList.md) reveals a grouped schedule.

## Experimental imports in shared components

- [experimental_LayoutConformance](experimental_LayoutConformance.md) passes its children through in either mode.
- [unstable_NativeView](unstable_NativeView.md) is the renderer’s View under a second name.
- [unstable_NativeText](unstable_NativeText.md) shares Text layout and line limits.
- [unstable_TextAncestorContext](unstable_TextAncestorContext.md) tells a label when it is inside Text.
- [unstable_VirtualView](unstable_VirtualView.md) draws a column of children without a rendering window.
- [unstable_VirtualColumn](unstable_VirtualColumn.md) lays out a small group from top to bottom.
- [unstable_VirtualRow](unstable_VirtualRow.md) lays out a row without horizontal scrolling.

## Remote and dialog APIs

- [Alert](Alert.md) asks for confirmation and gives Cancel initial focus.
- [BackHandler](BackHandler.md) returns from a detail panel before leaving the channel.
- [useTVEventHandler](useTVEventHandler.md) observes remote down, repeat and release events.

## Launch and lifecycle APIs

- [Platform](Platform.md) chooses remote instructions and reports the OS version when available.
- [Linking](Linking.md) receives the launch URL and later links while a channel runs.
- [AppState](AppState.md) hides optional artwork when the app leaves the foreground.
- [Appearance](Appearance.md) selects a readable palette when no device scheme is available.
- [Dimensions](Dimensions.md) sizes cards in layout units and rounds edges to the UI pixel grid.

## Accessibility and focus requests

- [AccessibilityInfo](AccessibilityInfo.md) respects reduced motion when opening a program guide.
- [findNodeHandle](findNodeHandle.md) requests focus on a mounted control and observes where focus lands.

## Drawing elements for library authors

- [drawing.Path](drawing.Path.md) draws an outline from path commands.
- [drawing.Rect](drawing.Rect.md) builds a pause icon from square rectangles.
- [drawing.Line](drawing.Line.md) keeps an explicit gap between two strokes.
- [drawing.Circle](drawing.Circle.md) draws a circular icon using a center and radius.
- [drawing.Ellipse](drawing.Ellipse.md) pairs an oval outline with a center mark.
- [drawing.G](drawing.G.md) shares color and opacity across a set of paths.
- [drawing.Text](drawing.Text.md) places a short label at a measured anchor.

## Styling and transitions

- [StyleSheet](StyleSheet.md) keeps a saved marker separate from the focus highlight.
- [LayoutAnimation](LayoutAnimation.md) keeps a program summary usable without a transition.

## Startup

- [launchDialogRef](launchDialogRef.md) marks the time spent choosing a profile before Home.
