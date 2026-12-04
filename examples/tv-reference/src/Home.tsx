import { memo, useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, View, type TVFocusScrollTarget } from "react-native";
import { Hero } from "./Hero";
import { NavRail, type Route } from "./NavRail";
import { Row } from "./Row";
import { focusById } from "./focusRegistry";
import { loadRow, rowTitles, rows, type CatalogRows, type Item } from "./data";
import { colors, size } from "./theme";

const contentWidth = size.width - size.railWidth;
const pageHeight = size.height - size.heroHeight;

/** Page up one whole row at a time, so the focused row sits at the top of the page. */
const planPage = ({ start }: TVFocusScrollTarget) =>
  Math.max(0, Math.floor(start / size.rowHeight) * size.rowHeight);

type HomeProps = {
  /** False while the detail screen or the profile picker covers Home. Home stays mounted either way. */
  readonly visible: boolean;
  readonly catalog?: CatalogRows;
  readonly route: Route;
  readonly onSelectNav: (id: string) => void;
  readonly onOpen: (item: Item, from: string) => void;
};

/**
 * The home screen: a navigation rail, a hero that follows focus and rows of
 * cards that arrive one after another from the simulated server.
 */
export function Home({ visible, route, onSelectNav, onOpen, catalog = rows }: HomeProps) {
  const [active, setActive] = useState<Item>(catalog[0][0]);
  const [loaded, setLoaded] = useState<readonly (readonly Item[] | undefined)[]>([]);
  // The first card asks for focus when it mounts, until focus has been on any card.
  const [preferFirst, setPreferFirst] = useState(true);
  const lastFocused = useRef<string | undefined>(undefined);
  useEffect(() => {
    let current = true;
    rowTitles.forEach((_, row) =>
      loadRow(row, catalog).then((items) => {
        if (!current) return;
        if (row === 0) console.log("RNR_TV_WAVE home-rows 0");
        setLoaded((previous) => {
          const next = previous.slice();
          next[row] = items;
          return next;
        });
      }),
    );
    return () => {
      current = false;
    };
  }, []);
  const onFocusItem = useCallback((item: Item) => {
    setActive(item);
    setPreferFirst(false);
  }, []);
  const open = useCallback(
    (item: Item, from: string) => {
      lastFocused.current = from;
      onOpen(item, from);
    },
    [onOpen],
  );
  // Back from the detail screen: put focus on the card that opened it.
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current && route === "home") focusById(lastFocused.current);
    wasVisible.current = visible;
  }, [visible, route]);
  const stub = route !== "home";
  return (
    <View
      nativeID="home"
      style={{
        display: visible ? "flex" : "none",
        flexDirection: "row",
        width: size.width,
        height: size.height,
        backgroundColor: colors.background,
      }}
    >
      <NavRail active={route} onSelect={onSelectNav} />
      <View style={{ width: contentWidth, height: size.height }}>
        <View style={{ display: stub ? "none" : "flex" }}>
          <Hero item={active} width={contentWidth} />
          <ScrollView
            nativeID="home-page"
            style={{ width: contentWidth, height: pageHeight }}
            tvFocusScrollPlan={planPage}
            showsVerticalScrollIndicator={false}
          >
            {rowTitles.map((title, row) =>
              loaded[row] ? (
                <Row
                  key={title}
                  title={title}
                  prefix="card"
                  row={row}
                  items={loaded[row]}
                  width={contentWidth}
                  heroLabel
                  onFocusItem={onFocusItem}
                  onOpen={open}
                  preferredColumn={row === 0 && preferFirst && route === "home" ? 0 : undefined}
                />
              ) : (
                <View
                  key={title}
                  style={{ width: contentWidth, height: size.rowHeight }}
                  nativeID={`row-pending:${row}`}
                />
              ),
            )}
          </ScrollView>
        </View>
        {stub ? <Stub route={route} /> : null}
      </View>
    </View>
  );
}

const Stub = memo(function Stub({ route }: { route: Route }) {
  return (
    <View style={{ position: "absolute", left: 60, top: 220, width: 900 }}>
      <Text style={{ fontSize: 44, color: colors.text }}>{route.toUpperCase()}</Text>
      <Text style={{ marginTop: 16, fontSize: 24, color: colors.muted }}>
        Nothing here yet. Back returns to Home; Left goes to the rail.
      </Text>
    </View>
  );
});
