import type { HostRegistration } from '../application';
import { Following } from './src/following.ts';

const following = new Following();

export const registration = {
  methods: {
    'follow-levels': {
      async subscribe(context, { id }) {
        const followed = await following.follow(id, (heard) => context.subscription.publish(heard), () => context.subscription.end());
        if (typeof followed !== 'function') return followed;
        context.subscription.onEnd(followed);
      },
    },
    'report-levels': {
      async call(_context, input) {
        return following.report(input);
      },
    },
  },
} satisfies HostRegistration;
