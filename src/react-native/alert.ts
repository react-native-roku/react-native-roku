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
  if (buttons && buttons.length > maximumButtons)
    throw new RokuHostError(
      "C03_ALERT",
      `A Roku alert shows at most ${maximumButtons} buttons; received ${buttons.length}`,
    );
  const request: AlertRequest = {
    id: ++sequence,
    title,
    message: message || undefined,
    buttons: buttons?.length ? buttons : [{ text: "OK" }],
    options,
  };
  useAlertDialog(AlertDialog);
  publish([...pendingAlerts(), request]);
}
export const Alert = Object.freeze({ alert });
