import { NavigationContainer } from "@react-navigation/native";
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { Pressable, ScrollView, Text, View } from "react-native";

type Routes = { Shelf: undefined; Item: { id: string } };
const Stack = createNativeStackNavigator<Routes>();
const linking = {
  prefixes: ["shelf://"],
  // A cold item link needs a screen underneath it for Back to reveal.
  config: { initialRouteName: "Shelf" as const, screens: { Shelf: "", Item: "item/:id" } },
};

function Shelf({ navigation }: NativeStackScreenProps<Routes, "Shelf">) {
  return (
    <View style={{ flex: 1, padding: 32 }}>
      <Text style={{ color: "white", fontSize: 32 }}>Shelf</Text>
      <ScrollView horizontal nativeID="shelf" style={{ width: 360, height: 100, flexGrow: 0 }}>
        {Array.from({ length: 6 }, (_, index) => (
          <Pressable
            key={index}
            nativeID={`card-${index}`}
            testID={`card-${index}`}
            accessibilityRole="button"
            onPress={() => navigation.push("Item", { id: String(index) })}
            style={({ focused }) => ({
              width: 120,
              height: 100,
              backgroundColor: focused ? "#3258ac" : "#303742",
            })}
          >
            <Text style={{ color: "white", fontSize: 26 }}>Item {index}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function Item({ route, navigation }: NativeStackScreenProps<Routes, "Item">) {
  return (
    <View style={{ flex: 1, padding: 32 }}>
      <Text style={{ color: "white", fontSize: 32 }}>Item {route.params.id}</Text>
      <Pressable
        nativeID={`close-${route.params.id}`}
        testID={`close-${route.params.id}`}
        accessibilityRole="button"
        style={({ focused }) => ({
          width: 320,
          height: 80,
          justifyContent: "center",
          backgroundColor: focused ? "#3258ac" : "#303742",
        })}
        onPress={() => navigation.goBack()}
      >
        <Text style={{ color: "white", fontSize: 26 }}>Back to shelf</Text>
      </Pressable>
    </View>
  );
}

export default function App() {
  return (
    <NavigationContainer linking={linking}>
      <Stack.Navigator
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#15191e" } }}
      >
        <Stack.Screen name="Shelf" component={Shelf} />
        <Stack.Screen name="Item" component={Item} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
