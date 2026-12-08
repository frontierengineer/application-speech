import type { WorkerRegistration } from '../application';
import { realMachine } from './src/machine.ts';
import { kokoro } from './src/synthesizer.ts';

export const registration = {
  speechSynthesizer: {
    mount(context) {
      return kokoro(context, realMachine);
    },
  },
} satisfies WorkerRegistration;
