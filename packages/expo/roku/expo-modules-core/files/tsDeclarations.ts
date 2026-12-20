/**
 * Replaces expo-modules-core/build/ts-declarations/global.js with nothing.
 *
 * Why: the library's index imports this file for its types only. The compiled file is
 * four lines, `import { EventEmitter } from './EventEmitter'` and three more like it, and
 * each of those four files is empty (`export {}`: they hold only type declarations).
 * React Native's bundler lets the unused names through; esbuild, which builds a Roku
 * app, stops with "No matching export". Nothing reads the imports, so nothing is lost.
 */
export {};
