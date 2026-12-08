// The same screen as CatalogScreen.tsx with the re-render work removed by the
// application instead of the renderer. It draws the identical native tree, so
// the device journey and its correctness replay apply unchanged. A focus move
// re-renders only the screen root, the title and the two cards whose focus
// changed: the card window is memoized, every callback it receives is stable,
// and each card is its own memoized component.
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ElementRef,
  type RefObject,
} from "react";
import { BackHandler, Pressable, ScrollView, Text, View } from "react-native";
import {
  catalogHeight,
  catalogLeft,
  catalogTitle,
  catalogTop,
  catalogWidth,
  cardLeft,
  cardTop,
  contentHeight,
  detailTitle,
  scrollFor,
  cardColor,
  cardFontSize,
  cardHeight,
  cardLabelHeight,
  cardWidth,
  focusColor,
  tiles,
  titleColor,
  titleFontSize,
  titleFrame,
  viewport,
} from "./shelf";

type CardNode = ElementRef<typeof Pressable> | null;
type Tile = (typeof tiles)[number];

const Title = memo(function Title({ active }: { active: number }) {
  return (
    <View
      style={{ position: "absolute", ...titleFrame }}
      importantForAccessibility="no-hide-descendants"
    >
      <Text
        nativeID="selection"
        style={{ width: titleFrame.width, fontSize: titleFontSize, color: titleColor }}
      >
        {catalogTitle(active)}
      </Text>
    </View>
  );
});

const Card = memo(function Card({
  tile,
  register,
  focus,
  press,
}: {
  tile: Tile;
  register: (index: number, node: CardNode) => void;
  focus: (index: number) => void;
  press: (index: number) => void;
}) {
  const { index, id, title } = tile;
  const ref = useCallback((node: CardNode) => register(index, node), [register, index]);
  const onFocus = useCallback(() => focus(index), [focus, index]);
  const onPress = useCallback(() => press(index), [press, index]);
  return (
    <Pressable
      ref={ref}
      nativeID={id}
      accessibilityRole="button"
      accessibilityLabel={title}
      onFocus={onFocus}
      onPress={onPress}
      style={({ focused }) => ({
        position: "absolute",
        left: cardLeft(index),
        top: cardTop(index),
        width: cardWidth,
        height: cardHeight,
        backgroundColor: focused ? focusColor : cardColor,
      })}
    >
      <Text
        style={{
          width: cardWidth,
          height: cardLabelHeight,
          fontSize: cardFontSize,
          color: titleColor,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
});

const CardWindow = memo(function CardWindow({
  scroll,
  register,
  focus,
  press,
}: {
  scroll: RefObject<ElementRef<typeof ScrollView> | null>;
  register: (index: number, node: CardNode) => void;
  focus: (index: number) => void;
  press: (index: number) => void;
}) {
  return (
    <ScrollView
      ref={scroll}
      nativeID="catalog-window"
      showsVerticalScrollIndicator={false}
      style={{
        position: "absolute",
        left: catalogLeft,
        top: catalogTop,
        width: catalogWidth,
        height: catalogHeight,
      }}
      contentContainerStyle={{ width: catalogWidth, height: contentHeight }}
    >
      <View nativeID="catalog-content" style={{ width: catalogWidth, height: contentHeight }}>
        {tiles.map((tile) => (
          <Card key={tile.id} tile={tile} register={register} focus={focus} press={press} />
        ))}
      </View>
    </ScrollView>
  );
});

export default function CatalogIdeal() {
  const [active, setActive] = useState(0);
  const [detail, setDetail] = useState<number | null>(null);
  const scroll = useRef<ElementRef<typeof ScrollView>>(null);
  const cards = useRef<CardNode[]>([]);
  const close = useRef<ElementRef<typeof Pressable>>(null);
  const restore = useRef(0);
  const offset = useRef(0);

  const register = useCallback((index: number, node: CardNode) => {
    cards.current[index] = node;
  }, []);
  const focus = useCallback((index: number) => {
    setActive(index);
    const next = scrollFor(index, offset.current);
    if (next !== offset.current) {
      offset.current = next;
      scroll.current?.scrollTo({ y: next });
    }
  }, []);
  const press = useCallback((index: number) => {
    restore.current = index;
    setDetail(index);
  }, []);
  const closeDetail = useCallback(() => setDetail(null), []);

  useEffect(() => {
    if (detail == null) cards.current[restore.current]?.focus();
    else close.current?.focus();
  }, [detail]);
  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (detail == null) return false;
      setDetail(null);
      return true;
    });
    return () => back.remove();
  }, [detail]);

  return (
    <View style={viewport}>
      <Title active={active} />
      <CardWindow scroll={scroll} register={register} focus={focus} press={press} />
      {detail != null && (
        <View aria-modal style={{ position: "absolute", ...viewport, backgroundColor: "#101014" }}>
          <Text
            nativeID="details"
            style={{
              position: "absolute",
              left: titleFrame.left,
              top: titleFrame.top,
              width: titleFrame.width,
              height: titleFrame.height,
              fontSize: titleFontSize,
              color: titleColor,
            }}
          >
            {detailTitle(detail)}
          </Text>
          <Pressable
            ref={close}
            nativeID="back-to-catalog"
            accessibilityRole="button"
            accessibilityLabel="Back to catalog"
            onPress={closeDetail}
            style={{
              position: "absolute",
              left: catalogLeft,
              top: catalogTop,
              width: cardWidth,
              height: cardHeight,
              backgroundColor: focusColor,
            }}
          >
            <Text
              style={{
                width: cardWidth,
                height: cardLabelHeight,
                fontSize: cardFontSize,
                color: titleColor,
              }}
            >
              Back
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
