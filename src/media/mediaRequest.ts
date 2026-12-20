/** Native ContentNode headers are flattened to "name: value" strings. */
export function validMediaHeader(name: string, value: unknown): boolean {
  return (
    /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) &&
    typeof value === "string" &&
    !/[\0\r\n]/.test(value)
  );
}
