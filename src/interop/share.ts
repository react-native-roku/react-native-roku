import type { ReactNode } from "react";
import { noRokuEquivalent } from "./noRokuEquivalent";

/**
 * `react-native-share` on Roku. A Roku has no share sheet and no apps to share
 * to. `Share.open` does what the package does when the person closes the sheet
 * without sharing: it rejects with `User did not share` (`failOnCancel` is on
 * by default), or with `failOnCancel: false` resolves `success: false` and
 * `dismissedAction: true`. `shareSingle` resolves `success: false`, and
 * `isPackageInstalled` resolves `isInstalled: false`.
 * Show the address or code as text or a QR code on screen instead.
 * The package's own sheet components draw nothing.
 */
const ADVICE =
  "Roku has no share sheet: show the link or code on screen, or as a QR code a phone can scan.";
export const Social = Object.freeze({
  Facebook: "facebook",
  FacebookStories: "facebookstories",
  Pagesmanager: "pagesmanager",
  Twitter: "twitter",
  Whatsapp: "whatsapp",
  Whatsappbusiness: "whatsappbusiness",
  Instagram: "instagram",
  InstagramStories: "instagramstories",
  Googleplus: "googleplus",
  Email: "email",
  Pinterest: "pinterest",
  Linkedin: "linkedin",
  Sms: "sms",
  Telegram: "telegram",
  Snapchat: "snapchat",
  Messenger: "messenger",
  Viber: "viber",
  Discord: "discord",
} as const);
export const ShareAsset = Object.freeze({
  BackgroundImage: "shareBackgroundImage",
  BackgroundVideo: "shareBackgroundVideo",
  StickerImage: "shareStickerImage",
  BackgroundAndStickerImage: "shareBackgroundAndStickerImage",
} as const);
export interface ShareOptions {
  readonly message?: string;
  readonly title?: string;
  readonly url?: string;
  readonly urls?: readonly string[];
  readonly subject?: string;
  readonly failOnCancel?: boolean;
  readonly [option: string]: unknown;
}
export interface ShareSingleOptions extends ShareOptions {
  readonly social: string;
}
export interface ShareSingleResult {
  success: boolean;
  message: string;
}
export interface ShareOpenResult extends ShareSingleResult {
  dismissedAction?: boolean;
}
export interface IsPackageInstalledResult {
  message: string;
  isInstalled: boolean;
}
const nothing = (_props: { readonly children?: ReactNode; readonly [prop: string]: unknown }) =>
  null;
export const Overlay = nothing;
export const Sheet = nothing;
export const Button = nothing;
export const ShareSheet = nothing;
const RNShare = {
  Button,
  ShareSheet,
  Overlay,
  Sheet,
  Social: {
    FACEBOOK: Social.Facebook,
    FACEBOOK_STORIES: Social.FacebookStories,
    PAGESMANAGER: Social.Pagesmanager,
    TWITTER: Social.Twitter,
    WHATSAPP: Social.Whatsapp,
    WHATSAPPBUSINESS: Social.Whatsappbusiness,
    INSTAGRAM: Social.Instagram,
    INSTAGRAM_STORIES: Social.InstagramStories,
    GOOGLEPLUS: Social.Googleplus,
    EMAIL: Social.Email,
    PINTEREST: Social.Pinterest,
    LINKEDIN: Social.Linkedin,
    SMS: Social.Sms,
    TELEGRAM: Social.Telegram,
    MESSENGER: Social.Messenger,
    SNAPCHAT: Social.Snapchat,
    VIBER: Social.Viber,
    DISCORD: Social.Discord,
  },
  async open(options: ShareOptions = {}): Promise<ShareOpenResult> {
    noRokuEquivalent("react-native-share", ADVICE);
    if (options.failOnCancel ?? true) throw new Error("User did not share");
    return { dismissedAction: true, success: false, message: "Roku has no share sheet" };
  },
  async shareSingle(_options: ShareSingleOptions): Promise<ShareSingleResult> {
    noRokuEquivalent("react-native-share", ADVICE);
    return { success: false, message: "Roku has no apps to share to" };
  },
  async isPackageInstalled(_packageName: string): Promise<IsPackageInstalledResult> {
    noRokuEquivalent("react-native-share", ADVICE);
    return { isInstalled: false, message: "Package is not installed" };
  },
} as const;
export default RNShare;
