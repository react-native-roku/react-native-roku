import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  pendingAlerts,
  publish,
  useAlertDialog,
  type AlertButton,
  type AlertOptions,
  type AlertRequest,
} from "./alertQueue";
import { AlertDialog } from "./alertDialog";

export type { AlertButton, AlertOptions } from "./alertQueue";
let sequence = 0;
const maximumButtons = 3;
function alert(
  title: string,
  message?: string,
  buttons?: readonly AlertButton[],
  options: AlertOptions = {},
): void {
  if (typeof title !== "string")
    throw new RokuHostError("C03_ALERT", "An alert title must be a string");
  // Android's alert dialog also shows three buttons at most.
  if (buttons && buttons.length > maximumButtons)
    degraded(
      "C03_ALERT",
      `A Roku alert shows at most ${maximumButtons} buttons; the first ${maximumButtons} of ${buttons.length} are shown.`,
    );
  const request: AlertRequest = {
    id: ++sequence,
    title,
    message: message || undefined,
    buttons: buttons?.length ? buttons.slice(0, maximumButtons) : [{ text: "OK" }],
    options,
  };
  useAlertDialog(AlertDialog);
  publish([...pendingAlerts(), request]);
}
export const Alert = Object.freeze({
  alert,
  prompt(_title?: string | null, ..._options: unknown[]) {
    degraded(
      "C03_ALERT",
      "Roku does not present an iOS text-entry alert; use TextInput to collect a response.",
      "C03_ALERT:prompt",
    );
  },
});
