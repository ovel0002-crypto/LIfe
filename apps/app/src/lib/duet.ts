import * as Clipboard from "expo-clipboard";
import { Linking } from "react-native";

/** Where Claude Duet lives on the web (the iOS/Android app takes over this link when installed). */
export const DUET_URL = "https://claude.ai/duet";

/**
 * Open Claude Duet, with a message ready to paste. Life's app has no AI of its own: anything you
 * want to talk through ("I'm sick today", "break this down") goes to Duet, which updates Life.
 */
export async function askDuet(message?: string): Promise<{ copied: boolean }> {
  let copied = false;
  if (message) {
    try {
      await Clipboard.setStringAsync(message);
      copied = true;
    } catch {}
  }
  await Linking.openURL(DUET_URL).catch(() => {});
  return { copied };
}
