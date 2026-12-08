import type { SurfaceRegistration } from '../application';
import { mountActivity } from './src/view/activity.ts';
import { mountConfiguration } from './src/view/configuration.ts';

export const registration = {
  panels: {
    activity: { mount: (context) => mountActivity(context) },
  },
  configuration: { mount: (context) => mountConfiguration(context) },
} satisfies SurfaceRegistration;
