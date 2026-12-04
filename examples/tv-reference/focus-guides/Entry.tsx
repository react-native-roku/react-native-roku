import { useRef, useState, type ComponentRef } from "react";
import { Pressable, Text, TVFocusGuideView, View } from "react-native";
import { colors } from "../src/theme";

const text = { color: colors.text, fontSize: 24 };
const box = (left: number, top: number, width: number, height: number) =>
  ({ position: "absolute", left, top, width, height }) as const;

function Tile({
  id,
  title,
  x,
  y,
  ref,
  onPress = () => {},
}: {
  id: string;
  title: string;
  x: number;
  y: number;
  ref?: React.Ref<ComponentRef<typeof Pressable>>;
  onPress?: () => void;
}) {
  return (
    <Pressable
      nativeID={id}
      ref={ref}
      onPress={onPress}
      style={({ focused }) => ({
        ...box(x, y, 180, 64),
        padding: 12,
        backgroundColor: focused ? colors.accentFill : colors.panel,
      })}
    >
      <Text style={text}>{title}</Text>
    </Pressable>
  );
}

export default function FocusGuides() {
  const [state, setState] = useState<"shown" | "hidden" | "unmounted">("shown");
  const outer = useRef<ComponentRef<typeof Pressable>>(null);
  const inner = useRef<ComponentRef<typeof Pressable>>(null);
  const fallback = useRef<ComponentRef<typeof Pressable>>(null);
  return (
    <View>
      <Text style={{ ...text, ...box(80, 80, 800, 50), fontSize: 38 }}>
        Nested focus guides · Target {state}
      </Text>
      <Tile id="guide:origin" title="Start" x={80} y={200} />
      <TVFocusGuideView destinations={[outer]} style={box(350, 160, 850, 420)}>
        <Tile id="guide:outer" title="Outer target" x={30} y={40} ref={outer} />
        <TVFocusGuideView
          destinations={[inner, fallback]}
          trapFocusRight
          style={box(320, 0, 440, 390)}
        >
          <Tile
            id="guide:fallback"
            title="Fallback"
            x={25}
            y={40}
            ref={fallback}
            onPress={() => setState("unmounted")}
          />
          {state !== "unmounted" && (
            <View style={[box(25, 160, 200, 80), state === "hidden" && { display: "none" }]}>
              <Tile
                id="guide:inner"
                title="Hide target"
                x={0}
                y={0}
                ref={inner}
                onPress={() => setState("hidden")}
              />
            </View>
          )}
        </TVFocusGuideView>
      </TVFocusGuideView>
      <Tile id="guide:outside" title="Outside trap" x={1340} y={320} />
    </View>
  );
}
