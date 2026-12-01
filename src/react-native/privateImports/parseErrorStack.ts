export interface StackFrame {
  readonly file?: string;
  readonly methodName: string;
  readonly lineNumber?: number;
  readonly column?: number;
}

/** `react-native/Libraries/Core/Devtools/parseErrorStack`: reads the lines of an `Error.stack`. */
export default function parseErrorStack(errorStack?: unknown): StackFrame[] {
  if (typeof errorStack !== "string") return [];
  const frames: StackFrame[] = [];
  for (const line of errorStack.split("\n")) {
    const match =
      /^\s*at\s+(?:(.*?)\s+\()?(.*?):(\d+)(?::(\d+))?\)?\s*$/.exec(line) ??
      /^(.*?)@(.*?):(\d+)(?::(\d+))?$/.exec(line);
    if (match)
      frames.push({
        methodName: match[1] || "<unknown>",
        file: match[2],
        lineNumber: Number(match[3]),
        column: match[4] === undefined ? undefined : Number(match[4]),
      });
  }
  return frames;
}
