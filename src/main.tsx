// Entry point: find out who is signed in and which profile to play, load that profile's game (or start a new egg) and show the screen.
// One page plays one profile: switching saves, sends, and reloads (docs/profiles-plan.md decision 8), so a page never holds two games.
import { render } from "preact";
import { installSound } from "./audio";
import { newSave } from "./game/state";
import * as api from "./sync/cloud";
import { canRemember, readChoice, writeChoice } from "./sync/choice";
import { loadCloudMeta, loadRoster, loadSave, writeCloudMeta, writeRoster } from "./sync/local";
import { gateFor, startPadCancelable } from "./sync/lock";
import type { Profile } from "./sync/profiles";
import { FIRST_KEYS, Roster, decideStart, keysFor, metaForProfile, parseStoredRoster, refreshStored } from "./sync/roster";
import { CloudSync, metaForNewGame, parseMeta } from "./sync/sync";
import type { Api, CloudMeta } from "./sync/sync";
import { App } from "./ui/App";
import { Game } from "./ui/game";
import { Picker } from "./ui/Picker";
import { PinPad } from "./ui/PinPad";
import "./ui/app.css";

async function start(): Promise<void> {
  installSound(); // sound is silent until the player first touches the page
  const root = document.getElementById("app");
  if (!root) return;
  const device = parseMeta(await loadCloudMeta()); // the device's account record (the first profile's): the one place that says who is signed in
  const remember = canRemember();
  const username = device?.signedIn ? device.username : null;
  const decision = decideStart({ username, roster: parseStoredRoster(await loadRoster()), chosen: readChoice(), canRemember: remember });
  root.textContent = ""; // remove the "loading" text from index.html

  // The door: a profile with a PIN asks for it before its game loads (src/sync/lock.ts). The pad looks at the account's list while it is up, and
  // with two or more players and a choice that can be kept it can be cancelled: the choice is forgotten and a new picker comes up in place.
  const enter = (profile: Profile | null, list: Profile[] | null): void => {
    const gate = gateFor("enter", profile?.id ?? null, list);
    if (gate.answer !== "ask" || username === null || list === null) {
      void open(root, device, remember, profile, list);
      return;
    }
    render(
      <PinPad
        mode="unlock"
        hashes={gate.hashes}
        cancelable={startPadCancelable(list.length, remember)}
        refresh={() => refreshStored(username, { list: api.fetchProfiles }, { write: writeRoster })}
        regate={(fresh) => gateFor("enter", profile?.id ?? null, fresh)}
        onFinish={() => void open(root, device, remember, profile, list)}
        onCancel={() => {
          writeChoice(null);
          pick(list);
        }}
      />,
      root,
    );
  };
  const pick = (list: Profile[]): void => {
    let opening = false; // (a new picker has a new one, so a tile tapped after Cancel works)
    const onPick = (profile: Profile): void => {
      if (opening) return; // a second tap while the first game loads must not start a second game on the same key
      opening = true;
      writeChoice(profile.id);
      enter(profile, list);
    };
    render(<Picker list={list} onPick={onPick} />, root);
  };

  if (decision.kind === "pick") pick(decision.list);
  else enter(decision.profile, decision.list);
}

// profile null: the first profile, with no list known (a signed out device, or a signed in one that has not met the list yet).
async function open(root: HTMLElement, device: CloudMeta | null, remember: boolean, profile: Profile | null, list: Profile[] | null): Promise<void> {
  const keys = profile === null ? FIRST_KEYS : keysFor(profile.id, list?.[0]?.id ?? null);
  const isFirst = keys === FIRST_KEYS;
  const saved = await loadSave(keys.save);
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
  const game = new Game(saved ?? newSave(Date.now(), seed), keys.save); // catches up on time away
  void game.saveNow();

  // The first profile reads its own record, as before. Another profile takes who is signed in from the device's record, and only its
  // revision and changed mark from its own (a profile opened for the first time here has none: it starts as one that never synced).
  const own = parseMeta(await loadCloudMeta(keys.cloud));
  const meta = isFirst || device === null ? own : metaForProfile(device, own);
  const profileId = isFirst ? null : profile!.id; // null: the account's first profile, which is what the server answers without one
  const cloudApi: Api = { ...api, fetchSave: () => api.fetchSave(profileId), sendSave: (put) => api.sendSave(put, profileId) };
  const cloud = new CloudSync(game, saved ? meta : metaForNewGame(meta), cloudApi, { writeMeta: (record) => writeCloudMeta(record, keys.cloud) }); // (no saved game: a new egg)
  cloud.start(); // signed out (the usual case): does nothing

  const roster = new Roster(
    device?.signedIn ? device.username : null,
    list,
    profile?.id ?? null,
    remember,
    { list: api.fetchProfiles, add: api.addProfile, rename: api.renameProfile, setPin: api.setPin },
    { write: writeRoster },
  );
  void roster.refresh();

  let ending = false;
  cloud.subscribe(() => {
    void roster.account(cloud.username); // signed in or out in Settings
    if (cloud.username === null) writeChoice(null); // nobody is signed in: an old choice must not open a profile when someone signs in again
    if (!isFirst && cloud.username === null && !ending) {
      // The session ended while another profile was open. The device's record is what says who is signed in, so it is changed here
      // (read again first, so nothing another window wrote is lost), and the page reloads into single player.
      ending = true;
      void endDeviceSession();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") cloud.flush();
    else {
      void cloud.sync();
      void roster.refresh();
    }
  });

  // Save, send, forget the choice and reload: the picker comes up (the account has 2 or more players, or there would be no chip).
  const onSwitch = async (): Promise<void> => {
    await game.saveNow();
    cloud.flush();
    writeChoice(null);
    window.location.reload();
  };

  render(<App game={game} cloud={cloud} roster={roster} onSwitch={() => void onSwitch()} />, root);
}

async function endDeviceSession(): Promise<void> {
  const record = parseMeta(await loadCloudMeta());
  if (record) await writeCloudMeta({ ...record, signedIn: false });
  writeChoice(null);
  window.location.reload();
}

void start();
