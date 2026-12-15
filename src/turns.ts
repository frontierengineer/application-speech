// Whose sentence Kokoro speaks next, for every utterance on this worker, one
// sentence at a time. It speaks faster than it is heard, so while one reply
// plays it can begin another; a reply that has begun is kept going before
// anything else:
//
//   1. of the replies being heard that could run out of audio before another
//      turn comes, the one that began first
//   2. else a reply with nothing to hear yet, the one that began first
//   3. else the one whose audio runs out soonest
//
// Utterances may be on as many surfaces or wait behind each other on one, and
// an engine is not told which. By the first rule a worker too slow for all of
// them still speaks the oldest without a break, which is also the one a
// surface plays first.

// One utterance's place among the others.
export interface Place {
  readonly order: number;
  // When what has been published of it will have been heard, if it played as
  // it came; null while nothing has.
  runsOutAt: number | null;
}

// Speaks one sentence, and answers whether it was rendered.
export type Speak = () => Promise<boolean>;

interface Waiting {
  place: Place;
  sounds: number;
  speak: Speak;
  done: () => void;
}

// How many turns' worth of audio a reply needs left not to be at risk.
const SPARE = 2;

export class Turns {
  private readonly now: () => number;
  private readonly waiting: Waiting[] = [];
  private places = 0;
  private speaking = false;
  // How long a sound takes to speak, learnt from each sentence, the last a
  // quarter of it.
  private msForSound: number | null = null;

  constructor(now: () => number) {
    this.now = now;
  }

  place(): Place {
    this.places += 1;
    return { order: this.places, runsOutAt: null };
  }

  // Answers once speak has run, or will not because its place was given up. An
  // utterance's sentences are spoken in the order they were asked for. speak
  // answers whatever goes wrong itself.
  run(place: Place, sounds: number, speak: Speak): Promise<void> {
    return new Promise((done) => {
      this.waiting.push({ place, sounds, speak, done });
      this.next();
    });
  }

  // Nothing more of it is spoken.
  giveUp(place: Place): void {
    for (const each of this.waiting.filter((waiting) => waiting.place === place)) {
      this.waiting.splice(this.waiting.indexOf(each), 1);
      each.done();
    }
  }

  private chosen(): Waiting | undefined {
    const firsts = this.waiting.filter((each, at) => this.waiting.findIndex(({ place }) => place === each.place) === at);
    const oldest = (among: Waiting[]): Waiting | undefined => among.reduce<Waiting | undefined>((first, each) => (first === undefined || each.place.order < first.place.order ? each : first), undefined);
    const enough = this.now() + SPARE * (this.msForSound ?? 0) * Math.max(...firsts.map(({ sounds }) => sounds));
    const left = ({ place }: Waiting): number => place.runsOutAt ?? Infinity;
    return oldest(firsts.filter((each) => left(each) < enough))
      ?? oldest(firsts.filter(({ place }) => place.runsOutAt === null))
      ?? firsts.reduce<Waiting | undefined>((soonest, each) => (soonest === undefined || left(each) < left(soonest) ? each : soonest), undefined);
  }

  private next(): void {
    if (this.speaking) return;
    const turn = this.chosen();
    if (turn === undefined) return;
    this.waiting.splice(this.waiting.indexOf(turn), 1);
    this.speaking = true;
    const began = this.now();
    void turn.speak().then((rendered) => {
      if (rendered) {
        const took = (this.now() - began) / Math.max(1, turn.sounds);
        this.msForSound = this.msForSound === null ? took : (this.msForSound * 3 + took) / 4;
      }
      this.speaking = false;
      turn.done();
      this.next();
    });
  }
}
