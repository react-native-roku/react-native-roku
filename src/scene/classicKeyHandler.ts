/** The SDK Scene initially owns focus above the key handler. A JS-only
 * spatial navigator has no native focusable descendant to receive its keys. */
export const classicKeyHandlerFields: Readonly<{ handleAllKeys: true; gainFocus?: boolean }> = {
  gainFocus: true,
  handleAllKeys: true,
};
