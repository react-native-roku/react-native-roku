import { Activity, Fragment, createElement as h, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { createSceneRoot, type SceneRoot } from "react-native-roku";
import { mountApplication as mountNativeApp } from "react-native-roku/application";
import type { RokuHostContext } from "react-native-roku/host";
import { colors } from "../src/theme";

const phases = ["Mounted", "Updated", "Hidden", "Restored", "Unmounted"];
const text = { color: colors.text, fontSize: 30 };

function draw(root: SceneRoot, phase: number) {
  const updated = phase > 0;
  root.render(
    h(
      Fragment,
      null,
      h("rectangle", {
        fields: {
          id: "raw:main",
          translation: [110, 420],
          width: updated ? 560 : 440,
          height: 190,
          color: updated ? "0x729DFFFF" : "0x2B3F7AFF",
        },
      }),
      phase < 4 &&
        h(Activity, {
          mode: phase === 2 ? "hidden" : "visible",
          children: root.portal(
            h("rectangle", {
              fields: {
                id: "raw:overlay",
                translation: [530, 485],
                width: 370,
                height: 120,
                color: "0xFF9B33FF",
              },
            }),
            "overlay",
          ),
        }),
    ),
  );
}

function RawPortals({ root }: { root: SceneRoot }) {
  const [phase, setPhase] = useState(0);
  return (
    <View style={{ padding: 110, gap: 32, alignItems: "flex-start" }}>
      <Text style={{ ...text, fontSize: 44, width: 620, height: 66 }}>Raw SceneGraph portal</Text>
      <Text style={{ ...text, width: 380, height: 48 }}>{phases[phase]}</Text>
      <Pressable
        nativeID="raw:next"
        hasTVPreferredFocus
        style={({ focused }) => ({
          width: 320,
          height: 90,
          padding: 18,
          backgroundColor: focused ? colors.accentFill : colors.panel,
        })}
        onPress={() => {
          const next = Math.min(phase + 1, phases.length - 1);
          draw(root, next);
          setPhase(next);
        }}
      >
        <Text style={{ ...text, width: 280, height: 54 }}>Next portal state</Text>
      </Pressable>
    </View>
  );
}

export function mountApplication(context: RokuHostContext) {
  const scene = context.scene;
  const scope = scene.create("group");
  scene.insert(scene.root, scope);
  const root = createSceneRoot({
    root: scope,
    create: scene.create.bind(scene),
    set: scene.set.bind(scene),
    insert: scene.insert.bind(scene),
    remove: scene.remove.bind(scene),
    subscribe: scene.subscribe.bind(scene),
    batch: scene.batch.bind(scene),
  });
  const dispose = () => {
    root.unmount();
    scene.remove(scene.root, scope);
  };
  try {
    draw(root, 0);
    return mountNativeApp(context, {
      createContent: () => ({ element: h(RawPortals, { root }), dispose }),
    });
  } catch (error) {
    dispose();
    throw error;
  }
}
