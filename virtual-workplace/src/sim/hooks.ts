/**
 * Shared business events. Applications publish what the student did; the simulation engine (when a
 * scenario is running in the open workspace) consumes them. Applications never import the engine.
 */
import type { CalEvent, Email } from '../workplace/model';

export interface SimHooks {
  emailSent?: (id: string, email: Email) => void;
  eventSaved?: (id: string, event: CalEvent, isNew: boolean) => void;
  contactsImported?: (count: number) => void;
}
export const simHooks: SimHooks = {};
