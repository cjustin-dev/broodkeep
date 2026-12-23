// The Care Log (Adult Mode): this stage's care mistakes, newest first. One component for the Growth Forecast panel and for the wide
// window's side panel, so the two cannot say different things. The plan is docs/desktop-plan.md, section 3.3.
import { logOf } from "../game/forecast";
import type { Forecast } from "../game/forecast";
import { useSecond } from "./AdultHud";
import type { Game } from "./game";

export function CareLog({ log }: { log: Forecast["log"] }) {
  return (
    <section class="fc-block">
      <h3>Care log</h3>
      {log.lines.length === 0 && log.unlisted === 0 ? (
        <p class="fc-note">No care mistakes in this stage.</p>
      ) : (
        <ul class="fc-list">
          {log.lines.map((line) => (
            <li key={line.at}>{line.text}</li>
          ))}
          {log.unlisted > 0 && <li>{log.unlisted === 1 ? "1 earlier one is not listed." : `${log.unlisted} earlier ones are not listed.`}</li>}
        </ul>
      )}
    </section>
  );
}

// The right-hand panel of a wide window (CSS shows it only there). A creature that is not alive has no log, so nothing is drawn.
export function CareLogSide({ game }: { game: Game }) {
  useSecond();
  const c = game.save.phase === "alive" ? game.save.creature : null;
  if (!c) return null;
  return (
    <aside class="care-side">
      <CareLog log={logOf(c, game.now())} />
    </aside>
  );
}
