export const button = ({ focused }: { focused: boolean }) => ({
  width: 480,
  height: 80,
  marginBottom: 24,
  paddingHorizontal: 16,
  justifyContent: "center" as const,
  backgroundColor: focused ? "#3258ac" : "#303742",
});

export const label = { color: "#ffffff", fontSize: 36 } as const;

// A link can supply a slug or an ID too large to increment exactly.
export function nextItemId(id: string | undefined) {
  if (typeof id !== "string" || !/^\d+$/.test(id)) return undefined;
  const next = Number(id) + 1;
  return Number.isSafeInteger(next) ? String(next) : undefined;
}
