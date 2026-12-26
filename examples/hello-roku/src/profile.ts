type Profile = {
  saved: string;
  draft?: { submitted: string; text: string };
};

type Action =
  | { type: "open" }
  | { type: "cancel" | "save" | "blur" }
  | { type: "change" | "submit"; text: string };

export const initialProfile: Profile = { saved: "Guest" };

export function profileNameOnSave({ saved, draft }: Profile): string {
  return draft ? draft.submitted.trim() || initialProfile.saved : saved;
}

export function editProfile(state: Profile, action: Action): Profile {
  const { saved, draft } = state;
  if (action.type === "open") return { saved, draft: { submitted: saved, text: saved } };
  if (!draft) return state;

  switch (action.type) {
    case "change":
      return { saved, draft: { ...draft, text: action.text } };
    case "submit":
      return { saved, draft: { submitted: action.text, text: action.text } };
    case "blur":
      // The keyboard can send live changes and then close without submitting.
      return { saved, draft: { ...draft, text: draft.submitted } };
    case "cancel":
      return { saved };
    case "save":
      return { saved: profileNameOnSave(state) };
  }
}
