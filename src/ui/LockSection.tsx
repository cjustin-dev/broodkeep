// The Lock part of Settings: set, change or remove the PIN of the grown-up who is playing. Shown only in an adult profile that is signed in,
// with the list known. The pad (ui/PinPad.tsx) asks for the PIN, and the hash is made here and sent; the list changes only from the server's
// answer, so a PIN that was not saved is never shown as set. (docs/profiles-plan.md section 11.2 item 8.)
import { useState } from "preact/hooks";
import { gateFor, kidsCanOpenAnAdult } from "../sync/lock";
import { hashPin } from "../sync/pin";
import type { Roster } from "../sync/roster";
import { PinPad } from "./PinPad";
import type { PadResult } from "./PinPad";
import { useRoster } from "./PlayersSection";

interface Open {
  mode: "set" | "change" | "clear";
  hashes: string[];
}

export function LockSection({ roster }: { roster: Roster }) {
  useRoster(roster);
  const [pad, setPad] = useState<Open | null>(null);
  const [status, setStatus] = useState("");
  const profile = roster.openProfile;
  if (!roster.signedIn || roster.list === null || profile === null || profile.kind !== "adult") return null;
  const list = roster.list;

  // Changing or removing asks for the current PIN first; the door says which hash that is.
  const ask = (mode: "change" | "clear"): void => {
    const gate = gateFor("lock", roster.openId, list);
    if (gate.answer === "ask") setPad({ mode, hashes: gate.hashes });
  };

  const finish = async (result: PadResult, pin?: string): Promise<void> => {
    setPad(null);
    if (result === "close") return; // the PIN was cleared elsewhere meanwhile: nothing to send
    const removing = result === "remove";
    const failed = (why: string): void => setStatus(`The PIN was not ${removing ? "removed" : "saved"}. ${why}`);
    let hash: string | null = null;
    if (!removing) {
      try {
        hash = await hashPin(pin ?? "");
      } catch {
        return failed("This browser cannot make one here.");
      }
    }
    const failure = await roster.setPin(profile.id, hash);
    if (failure) return failed(failure);
    setStatus(removing ? "PIN removed." : "PIN saved.");
  };

  return (
    <fieldset>
      <legend>Lock</legend>
      <p class="hint">
        {profile.pinHash === undefined
          ? `A 4 digit PIN keeps kids out of ${profile.name}'s game and out of the grown-up settings.`
          : `${profile.name} has a PIN. It is asked every time this player is opened.`}
      </p>
      <div class="row">
        {profile.pinHash === undefined ? (
          <button class="btn small" disabled={roster.busy} onClick={() => setPad({ mode: "set", hashes: [] })}>
            Set a PIN
          </button>
        ) : (
          <>
            <button class="btn small" disabled={roster.busy} onClick={() => ask("change")}>
              Change PIN
            </button>
            <button class="btn small" disabled={roster.busy} onClick={() => ask("clear")}>
              Remove PIN
            </button>
          </>
        )}
      </div>
      {status && (
        <p class="hint" role="status">
          {status}
        </p>
      )}
      {kidsCanOpenAnAdult(list) && <p class="hint">Kids can open a grown-up player that has no PIN.</p>}
      {pad && (
        <PinPad
          mode={pad.mode}
          hashes={pad.hashes}
          cancelable
          refresh={pad.mode === "set" ? null : () => roster.refresh()}
          regate={(fresh) => gateFor("lock", roster.openId, fresh)}
          onFinish={(result, pin) => void finish(result, pin)}
          onCancel={() => setPad(null)}
        />
      )}
    </fieldset>
  );
}
