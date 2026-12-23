// The whole screen: stats on top, the room in the middle, care buttons underneath.
import { useEffect, useRef, useState } from "preact/hooks";
import { useRegisterSW } from "virtual:pwa-register/preact";
import { eggSprite } from "../art/sprites";
import { softLine, softText } from "../data/soft";
import { startNewEgg } from "../game/actions";
import { isAdultMode } from "../game/hud";
import { formName } from "../game/retire";
import { isSoft } from "../game/soft";
import { gateFor } from "../sync/lock";
import type { PadMode } from "../sync/lock";
import type { Roster } from "../sync/roster";
import type { CloudSync } from "../sync/sync";
import { ActionBar } from "./ActionBar";
import { AdultHeader } from "./AdultHud";
import { ArenaBar } from "./ArenaBar";
import { DecorateBar } from "./DecorateBar";
import { DevPanel } from "./DevPanel";
import type { Game } from "./game";
import { GiftCard } from "./GiftCard";
import { HabitatBar } from "./HabitatBar";
import { ForecastPanel } from "./ForecastPanel";
import { HaulCard } from "./HaulCard";
import { BookPanel } from "./BookPanel";
import { CareLogSide } from "./CareLog";
import { Icon, Pic } from "./Icon";
import { Nav } from "./Nav";
import { PinPad } from "./PinPad";
import { WhoChip } from "./PlayersSection";
import { SettingsPanel } from "./SettingsPanel";
import { ShopPanel } from "./ShopPanel";
import { TrainGame } from "./TrainGame";
import { Stage } from "./Stage";
import { StatBars } from "./StatBars";
import { useGame } from "./useGame";

// An app left open for days still looks for a new version now and then.
const UPDATE_CHECK_MS = 60 * 60_000;

const deathText = {
  hunger: "It went too long without food.",
  sickness: "It was sick for too long.",
  neglect: "It was left alone for too long.",
};

function DeathCard({ game }: { game: Game }) {
  const { creature, death } = game.save;
  const soft = isSoft(game.save); // Soft Mode: the creature "fell asleep" (the save still says it died)
  const name = creature ? formName(creature.formId, soft) : "Your creature";
  return (
    <section class="death">
      <p class="death-title">{soft ? softLine(softText.title, name) : `${name} has passed away.`}</p>
      {death && <p class="hint">{soft ? softText.hint[death.cause] : deathText[death.cause]}</p>}
      <button class="btn wide" onClick={() => game.act((s, now) => startNewEgg(s, now))}>
        <Pic sprite={eggSprite("speckled")} id="egg:speckled" px={48} />
        <span>New egg</span>
      </button>
    </section>
  );
}

export function App({ game, cloud, roster, onSwitch }: { game: Game; cloud: CloudSync; roster: Roster; onSwitch: () => void }) {
  useGame(game);
  const [panel, setPanel] = useState<"settings" | "dev" | "book" | "forecast" | "shop" | null>(null);

  // Settings, and the developer panel from them, may ask for a PIN first; src/sync/lock.ts says which asks, for which profile.
  const [pad, setPad] = useState<{ action: "settings" | "dev"; mode: PadMode; hashes: string[]; then: () => void } | null>(null);
  const through = (action: "settings" | "dev", then: () => void): void => {
    const gate = gateFor(action, roster.openId, roster.list);
    if (gate.answer === "free") then();
    else if (gate.answer === "ask") setPad({ action, mode: gate.mode, hashes: gate.hashes, then });
  };
  const openSettings = (): void => through("settings", () => setPanel("settings"));

  // The installed app keeps its own copy of the game's files (a service worker). A new version waits until the player taps "Update
  // now" in Settings: reloading by itself could cut in on play. The game is saved and sent to the account first.
  const askedForUpdate = useRef(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    // When the new version takes over, only the window whose player asked reloads. A second window of the game is left alone.
    onNeedReload: () => {
      if (askedForUpdate.current) window.location.reload();
    },
    onRegisteredSW: (_url, registration) => {
      if (!registration) return;
      window.setInterval(() => registration.update().catch(() => undefined), UPDATE_CHECK_MS); // (fails while offline: nothing to do)
    },
  });
  const update = needRefresh
    ? async (): Promise<void> => {
        askedForUpdate.current = true;
        await game.saveNow(); // on this device first
        cloud.flush(); // then to the account: a request that goes on after the reload
        // The new worker waits for the message. If another window already applied the update, none waits: this window only has to
        // reload onto the files the worker already serves.
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration?.waiting) await updateServiceWorker(true);
        else window.location.reload();
      }
    : null;

  // `Game` cannot see which panel is open, and an initiative's bubble must not wait behind one (docs/adult-a3-plan.md section 14, decision 4): tell it.
  useEffect(() => {
    game.setMenuOpen(panel !== null);
  }, [game, panel]);

  // Keep time moving, and save when the page is hidden or closed.
  useEffect(() => {
    const timer = window.setInterval(() => game.tick(), 1000);
    const onVisibility = (): void => {
      if (document.visibilityState === "visible") game.tick();
      else void game.saveNow();
    };
    const onHide = (): void => void game.saveNow();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHide);
    };
  }, [game]);

  const save = game.save;
  return (
    <main class="app">
      {isAdultMode(save) ? (
        <AdultHeader
          game={game}
          roster={roster}
          onSwitch={onSwitch}
          onBook={() => setPanel("book")}
          onSettings={openSettings}
          onForecast={() => setPanel("forecast")}
        />
      ) : (
        <>
          <header class="top">
            <StatBars stats={save.phase === "alive" && save.creature ? save.creature.stats : null} />
            <button class="btn gear" aria-label="Creature Book" onClick={() => setPanel("book")}>
              <Icon name="book" px={28} />
            </button>
            <button class="btn gear" aria-label="Settings" onClick={openSettings}>
              <Icon name="settings" px={28} />
            </button>
          </header>
          <WhoChip roster={roster} onSwitch={onSwitch} />
        </>
      )}
      <Stage game={game} />
      <div class="dock">
        {game.decor ? (
          <DecorateBar game={game} />
        ) : save.phase === "dead" ? (
          <DeathCard game={game} />
        ) : (
          <>
            {save.phase === "alive" && <Nav game={game} onShop={() => setPanel("shop")} />}
            {game.atHabitat ? <HabitatBar game={game} /> : game.atArena ? <ArenaBar game={game} /> : <ActionBar game={game} />}
          </>
        )}
      </div>
      {isAdultMode(save) && <CareLogSide game={game} />}
      <HaulCard game={game} />
      {panel === null && <GiftCard game={game} />}
      {panel === "settings" && <SettingsPanel game={game} cloud={cloud} update={update} roster={roster} onClose={() => setPanel(null)} onDev={() => through("dev", () => setPanel("dev"))} />}
      {panel === "dev" && <DevPanel game={game} onClose={() => setPanel(null)} />}
      {panel === "book" && <BookPanel game={game} onClose={() => setPanel(null)} />}
      {panel === "forecast" && <ForecastPanel game={game} onClose={() => setPanel(null)} />}
      {panel === "shop" && <ShopPanel game={game} onClose={() => setPanel(null)} />}
      {game.training && <TrainGame game={game} />}
      {pad && (
        <PinPad
          mode={pad.mode}
          hashes={pad.hashes}
          cancelable
          refresh={() => roster.refresh()}
          regate={(list) => gateFor(pad.action, roster.openId, list)}
          onFinish={() => {
            setPad(null);
            pad.then();
          }}
          onCancel={() => setPad(null)}
        />
      )}
    </main>
  );
}
