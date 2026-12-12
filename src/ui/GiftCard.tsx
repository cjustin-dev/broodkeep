// "A gift from Pebblin": the card a completed life leaves for the creature that hatched after it (docs/adult-a4-plan.md section 18). Adult Mode only; Kid Mode has no card.
// It shows over the room once nothing else holds it back (Game.giftShowing). The three gifts are buttons with their exact numbers; one the life did not earn is a dimmed row that says what
// it needed and what this life had. "Decide later" puts the card away for this visit, "No gift" sets the gift aside for good.
import { useEffect, useRef } from "preact/hooks";
import { legacyColour } from "../art/recolour";
import { declineGift } from "../game/actions";
import { giftOffers, legacyOf, legacyText, waitingLife } from "../game/legacy";
import type { Offer } from "../game/legacy";
import { formName, lifeDates } from "../game/retire";
import { isSoft } from "../game/soft";
import type { GiftKind, RetiredLife } from "../game/state";
import type { Game } from "./game";
import { Icon } from "./Icon";

// The row's picture: the colour's swatch (the creature's own rule, so the card cannot disagree with the creature), or an icon.
function Picture({ kind, life }: { kind: GiftKind; life: RetiredLife }) {
  if (kind === "tint") {
    const colour = legacyColour({ legacy: legacyOf(life, "tint") });
    return <span class="gift-swatch" style={colour ? { background: colour } : undefined} aria-hidden="true" />;
  }
  return (
    <span class="gift-pic" aria-hidden="true">
      <Icon name={kind === "stat" ? "sword" : "ball"} px={40} />
    </span>
  );
}

function effectOf(offer: Offer, life: RetiredLife, name: string): string {
  if (offer.kind === "tint") return legacyText.effect.tint(name) + (life.perfect === true ? ` ${legacyText.perfectColour}` : "");
  if (offer.kind === "stat") return offer.stat ? legacyText.effect.stat(offer.stat) : "";
  return legacyText.effect.toy;
}

export function GiftCard({ game }: { game: Game }) {
  const card = useRef<HTMLDivElement>(null);
  const showing = game.giftShowing();
  const life = waitingLife(game.save);
  useEffect(() => {
    if (!showing) return;
    card.current?.querySelector<HTMLButtonElement>("button.gift-pick")?.focus(); // the first gift the life earned (the colour, always)
    // Tab stays on the card: it covers the screen, and the page under it must not be reachable. The listener is on the document, because a click on the dim part leaves the focus on the page.
    const trap = (e: KeyboardEvent): void => {
      if (e.key !== "Tab") return;
      const buttons = Array.from(card.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!first || !last) return;
      const here = document.activeElement;
      if (!here || !card.current?.contains(here)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && here === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && here === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => document.removeEventListener("keydown", trap);
  }, [showing]);
  if (!showing || !life) return null;
  const name = formName(life.formId, isSoft(game.save));

  return (
    <section class="gift" role="dialog" aria-modal="true" aria-label={legacyText.heading(name)}>
      <div class="gift-card" ref={card}>
        <h2 class="gift-title">
          <Icon name="gift" px={32} />
          <span>{legacyText.heading(name)}</span>
        </h2>
        <p class="gift-dates">
          {lifeDates(life)}
          {life.perfect === true && (
            <span class="gift-star" role="img" aria-label={legacyText.star}>
              <Icon name="star" px={16} />
            </span>
          )}
        </p>
        <p class="hint">{legacyText.intro(name)}</p>
        <ul class="gift-list">
          {giftOffers(life).map((offer) => (
            <li key={offer.kind}>
              {offer.earned ? (
                <button class="btn retire-btn gift-pick" onClick={() => game.passGift(offer.kind)}>
                  <Picture kind={offer.kind} life={life} />
                  <span class="gift-text">
                    <span class="gift-name">{legacyText.title[offer.kind]}</span>
                    <span class="gift-effect">{effectOf(offer, life, name)}</span>
                  </span>
                </button>
              ) : (
                <div class="gift-row gift-off">
                  <Picture kind={offer.kind} life={life} />
                  <span class="gift-text">
                    <span class="gift-name">{legacyText.title[offer.kind]}</span>
                    <span class="gift-effect">{legacyText.unearned(offer.kind, life)}</span>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
        <div class="gift-actions">
          <button class="btn retire-btn" onClick={() => game.putGiftOff()}>
            {legacyText.later}
          </button>
          <button class="btn retire-btn" onClick={() => game.act((save, now) => declineGift(save, now))}>
            {legacyText.none}
          </button>
        </div>
      </div>
    </section>
  );
}
