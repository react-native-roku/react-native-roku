import { Pressable, Text, View } from "react-native";
import { createNativeRoot, NativeInput } from "react-native-roku";
import type { MountedRokuApplication, RokuHostContext } from "react-native-roku/host";
import { colors } from "../src/theme";

const caption = { color: colors.text, fontSize: 28 };

export function mountApplication(context: RokuHostContext): MountedRokuApplication {
  const input = new NativeInput();
  const root = createNativeRoot(context.scene, { ...context, input });
  const style = { width: 261, height: 70, fontSize: 36, color: colors.accent };
  const barStyle = { width: 261, height: 24, backgroundColor: colors.accent };
  let wide = false;
  const changeStyle = () => {
    wide = !wide;
    style.width = barStyle.width = wide ? 762 : 261;
    style.color = wide ? "#FFAB57" : colors.accent;
    root.refreshNative();
  };
  try {
    root.render(
      <View style={{ padding: 100, gap: 32, alignItems: "flex-start" }}>
        <Text style={{ ...caption, fontSize: 44 }}>Native style refresh</Text>
        <Pressable
          nativeID="mutable:refresh"
          hasTVPreferredFocus
          onPress={changeStyle}
          style={({ focused }) => ({
            padding: 18,
            backgroundColor: focused ? colors.accentFill : colors.panel,
          })}
        >
          <Text style={caption}>Change width and colour</Text>
        </Pressable>
        <View style={barStyle} />
        <Text style={style} numberOfLines={1}>
          First title
        </Text>
        <Text style={style} numberOfLines={1}>
          Second title
        </Text>
        <Text style={caption}>This label stays the same</Text>
      </View>,
    );
  } catch (error) {
    root.unmount();
    input.dispose();
    throw error;
  }
  return {
    remote: (event) => input.dispatch(event),
    publishSystem: (snapshot) => context.system.publish(snapshot),
    whenCommitted: root.whenCommitted,
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}
