import { useRef, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { rows } from "../src/data";
import { colors, size } from "../src/theme";

const tiles = rows[0].slice(0, 8);

export default function UnmaskedReveal() {
  const loaded = useRef(new Set<string>());
  const [stage, setStage] = useState<"start" | "loading" | "ready">("start");
  const [failure, setFailure] = useState<string>();
  const visible = stage === "ready";
  return (
    <View
      style={{
        width: size.width,
        height: size.height,
        padding: 100,
        gap: 32,
        backgroundColor: colors.background,
      }}
    >
      <Text style={{ fontSize: 44, color: colors.text }}>Unmasked poster reveal</Text>
      <Pressable
        key={visible ? "ready" : "start"}
        nativeID={visible ? "burst:ready" : "burst:start"}
        hasTVPreferredFocus
        onPress={() => {
          if (stage === "start") setStage("loading");
        }}
        style={{ width: 460, height: 70, padding: 15, backgroundColor: colors.accentFill }}
      >
        <Text style={{ fontSize: 26, color: colors.text }}>
          {failure ??
            (visible
              ? "Eight posters ready"
              : stage === "loading"
                ? "Decoding posters…"
                : "Load and reveal posters")}
        </Text>
      </Pressable>
      <View style={{ width: 1_450, flexDirection: "row", flexWrap: "wrap", gap: 24 }}>
        {tiles.map((tile, index) => (
          <View key={tile.id} style={{ width: 335, height: 267, backgroundColor: colors.panel }}>
            {stage !== "start" ? (
              <Image
                nativeID={`burst:poster:${index + 1}`}
                source={tile.art}
                resizeMode="cover"
                style={{ width: 335, height: 224, opacity: visible ? 1 : 0 }}
                onLoad={() => {
                  loaded.current.add(tile.id);
                  if (loaded.current.size === tiles.length) {
                    console.log(`RNR_TV_UNMASKED_REVEAL ${loaded.current.size}`);
                    setStage("ready");
                  }
                }}
                onError={() => setFailure(`Poster ${index + 1} failed to decode`)}
              />
            ) : (
              <View style={{ height: 224 }} />
            )}
            <Text style={{ fontSize: 24, paddingLeft: 14, color: colors.text }}>
              Poster {index + 1}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
