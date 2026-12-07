import { useCallback, useEffect, useLayoutEffect, useState, type ComponentType } from "react";
import { BackHandler, View } from "react-native";
import { beginLaunchDialog } from "react-native-roku/launch-dialog";
import { Detail } from "./Detail";
import { Home } from "./Home";
import type { Route } from "./NavRail";
import { ProfilePicker } from "./ProfilePicker";
import type { Item } from "./data";
import { colors, size } from "./theme";

/**
 * A reference TV application for react-native-roku, built only on its public
 * API. Nothing here loads from a network; every delay is a fixed timer.
 *
 * Screens: a profile picker, then Home (rail, hero, rows) and a detail screen
 * that covers it. Home stays mounted but hidden under the detail screen and the
 * picker, as a covered native screen would.
 */
export default function App({
  shapes: Shapes,
}: { readonly shapes?: ComponentType<{ readonly onExit: () => void }> } = {}) {
  const [pickerOpen, setPickerOpen] = useState(true);
  const [shellMounted, setShellMounted] = useState(false);
  const [route, setRoute] = useState<Route | "shapes">("home");
  const [detail, setDetail] = useState<Item | null>(null);
  useLayoutEffect(
    () => (pickerOpen && !shellMounted ? beginLaunchDialog() : undefined),
    [pickerOpen, shellMounted],
  );
  const pick = useCallback(
    (index: number) => {
      if (index === 3 && Shapes) {
        setRoute("shapes");
        setPickerOpen(false);
        return;
      }
      console.log("RNR_TV_SCREEN home");
      setShellMounted(true);
      setPickerOpen(false);
    },
    [Shapes],
  );
  const open = useCallback((item: Item) => {
    console.log(`RNR_TV_SCREEN detail ${item.id}`);
    setDetail(item);
  }, []);
  const closeDetail = useCallback(() => {
    console.log("RNR_TV_SCREEN back-to-home");
    setDetail(null);
  }, []);
  const selectNav = useCallback((id: string) => {
    if (id === "profile") setPickerOpen(true);
    else setRoute(id as Route);
  }, []);
  useEffect(() => {
    // Back on a section other than Home goes to Home; on Home it closes the app.
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (pickerOpen || route === "home" || route === "shapes") return false;
      setRoute("home");
      return true;
    });
    return () => subscription.remove();
  }, [pickerOpen, route]);
  if (route === "shapes" && Shapes) {
    return (
      <Shapes
        onExit={() => {
          setRoute("home");
          setPickerOpen(true);
        }}
      />
    );
  }
  return (
    <View style={{ width: size.width, height: size.height, backgroundColor: colors.background }}>
      {shellMounted ? (
        <View
          style={{
            display: pickerOpen ? "none" : "flex",
            width: size.width,
            height: size.height,
          }}
        >
          <Home
            visible={!pickerOpen && !detail}
            route={route === "shapes" ? "home" : route}
            onSelectNav={selectNav}
            onOpen={open}
          />
          {detail ? (
            <Detail key={detail.id} item={detail} onBack={closeDetail} onOpenRelated={open} />
          ) : null}
        </View>
      ) : null}
      {pickerOpen ? <ProfilePicker onPick={pick} /> : null}
    </View>
  );
}
