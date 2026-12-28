import { toast } from "sonner";
import { useFloor } from "./store";

type Floor = ReturnType<typeof useFloor.getState>;

// A guest plays without a Discord login: every game runs as practice and nothing is saved.
const guest = (s: Floor) => !s.onboarded || !s.verifyT || !s.verifyS;

export const useGuest = (): boolean => useFloor(guest);
export const isGuest = (): boolean => guest(useFloor.getState());

/** Says at the end of a practice game that nothing was kept, and shows guests the way to change that. */
export function unsaved(what: string): void {
  if (!isGuest()) {
    toast(`Practice. ${what}`);
    return;
  }
  toast(what, {
    id: "guest-unsaved",
    description: "Verify with Discord to save your scores and earn points.",
    duration: 9000,
    action: { label: "Verify", onClick: () => window.location.assign("/verify") },
  });
}
