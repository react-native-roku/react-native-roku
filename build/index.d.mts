export declare const supportedBindingLevels: readonly number[];
export declare const packageRoot: string;
export declare const adapterModules: Readonly<Record<string, string>>;
export declare const adapterSubpaths: Readonly<Record<string, string>>;
export declare function resolveAdapter(specifier: string): string | null;
export declare function resolveRuntime(subpath?: string): string;
export declare function isRuntimeSource(path: string): boolean;
export interface RuntimeInput {
  readonly path: string;
  readonly sha256: string;
}
export interface NativeComponents {
  readonly AppControl: string;
  readonly TextRaster: string;
  readonly SystemLabelMetrics?: string;
  readonly TextRasterTask: string;
  readonly DeviceFacts: string;
  readonly DeviceFactsTask: string;
  readonly SecureTextSocketTask: string;
  readonly Audio: string;
  readonly AnimatedImage: string;
  readonly BitmapLabel?: string;
  readonly TestChannelStore?: string;
}
export declare const nativeComponents: NativeComponents;
export declare function prepareNativeComponents(
  generatedDirectory: string,
  options?: { bitmapLabels?: boolean; testChannelStore?: boolean },
): {
  components: NativeComponents;
  files: RuntimeInput[];
};
export declare function runtimeInputs(): RuntimeInput[];
/** The `MAJOR.MINOR` of the React Native release the registry pins for `react-native`. */
export declare function packagedReactNativeMinor(): string;
