import { h, icon } from './dom';
import { figures, verdict, type Run } from './telemetry';

/** The numbers a ride really has: after a fall on the way to the bend there is nothing to say about the bend. */
export const numbers = (run: Run) => figures(run).filter(([, value]) => value !== 'not reached' && value !== 'did not finish');

/** Says how the ride ended, over the picture, once it has been watched to the end. */
export class ResultCard {
  private title = h('h2'); private cause = h('p', { class: 'cause' }); private figs = h('dl'); private road = h('p', { class: 'road', hidden: true }); private said = h('p', { class: 'sr', 'aria-live': 'polite' });
  /** Room for advice on the ride, above the numbers. */ notes = h('div', { class: 'notes slot' });
  /** More buttons go here, for example one to share the ride. */
  actions = h('div', { class: 'acts' }); onclose = () => {};
  el = h('section', { class: 'result', hidden: true, 'aria-label': 'How the ride ended' });
  private again: HTMLElement; /** After the computer's ride, which would only be the same again */ private own: HTMLElement;
  constructor(on: { again: () => void; own: () => void; replay: () => void }) {
    this.again = h('button', { type: 'button', class: 'primary', 'aria-keyshortcuts': 'r', onclick: on.again }, 'Ride again', h('kbd', {}, 'R')); this.own = h('button', { type: 'button', class: 'primary', onclick: on.own }, 'Ride it yourself');
    this.actions.append(this.own, this.again, h('button', { type: 'button', onclick: on.replay }, icon('play'), 'Watch the replay'));
    this.el.append(h('div', { class: 'say' }, this.title, this.cause), h('button', { type: 'button', class: 'quiet round', 'aria-label': 'Close', title: 'Close (Esc)', onclick: () => this.onclose() }, icon('close')), this.notes, this.road, this.figs, this.actions);
  }
  /** Read out by screen readers. It has to be on the page before its text changes. */
  get voice() { return this.said; }
  /** `mine` when the user was riding. */
  show(run: Run, mine: boolean) {
    this.own.hidden = mine; this.again.hidden = !mine;
    const v = verdict(run); this.title.textContent = v.title; this.title.className = v.bad ? 'bad' : ''; this.cause.textContent = v.cause; const w = run.road; this.road.hidden = !w;
    if (w) this.road.textContent = `${w.passed} of ${w.bends} ${w.bends === 1 ? 'bend' : 'bends'} ridden${v.bad ? '.' /* where it went wrong is said above */ : ` in ${w.time.toFixed(1)} s. Tightest: ${w.tightest}. Most grip used: ${w.hardest}.`}`;
    const figs = numbers(run); this.figs.hidden = !figs.length; this.figs.replaceChildren(...figs.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value)))); this.said.textContent = `${v.title}. ${v.cause}`; this.el.hidden = false;
  }
  hide() { this.el.hidden = true; this.said.textContent = ''; }
}
