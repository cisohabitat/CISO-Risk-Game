/**
 * The inbox is a narrative surface, not the event database (plan §28.2).
 * Only things a CISO would actually be told land here.
 */
import { messageReturnKind } from './returns'
import type { ContentIndex, EventPriority, EventType, GameState, InboxMessage } from '../types'

export interface MessageDraft {
  from: string
  subject: string
  body: string
  type: EventType
  priority?: EventPriority
  decisionId?: string
  relatedNodeIds?: string[]
  eventId?: string
  /** Explicit return grouping; absent in older saves. Never inferred from prose. */
  returnGroup?: string
  signalCampaignId?: string
  incidentId?: string
  pinned?: boolean
}

export function pushMessage(state: GameState, draft: MessageDraft): InboxMessage {
  state.inbox.counter += 1
  const message: InboxMessage = {
    id: `msg-${state.inbox.counter}`,
    day: state.currentDay,
    from: draft.from,
    subject: draft.subject,
    body: draft.body,
    type: draft.type,
    priority: draft.priority ?? 'routine',
    read: false,
    pinned: draft.pinned ?? false,
    decisionId: draft.decisionId,
    relatedNodeIds: draft.relatedNodeIds ?? [],
    eventId: draft.eventId,
    signalCampaignId: draft.signalCampaignId,
    returnGroup: draft.returnGroup,
    incidentId: draft.incidentId,
  }
  state.inbox.messages.unshift(message)
  // Keep the inbox bounded: old routine traffic ages out, open decisions never do.
  if (state.inbox.messages.length > 220) {
    const keep: InboxMessage[] = []
    for (const item of state.inbox.messages) {
      // SOC warnings stay: an incident's reconstruction lists them, and the
      // February ones had aged out of a year that cited them (576dc10
      // playtest, MN-126).
      if (keep.length < 180 || item.pinned || item.signalCampaignId || (item.decisionId && !item.read)) keep.push(item)
    }
    state.inbox.messages = keep
  }
  return message
}

export function unreadCount(state: GameState): number {
  return state.inbox.messages.filter((m) => !m.read).length
}

/** Reference mail stays readable/searchable but does not inflate the update badge. */
export function isReferenceMail(state: GameState, index: ContentIndex, message: InboxMessage): boolean {
  if (messageReturnKind(message, index) || message.signalCampaignId) return false
  const event = message.eventId ? index.event.get(message.eventId) : undefined
  if (event?.effectsOnReveal?.some((effect) => ['budget.change', 'capacity.change', 'team.vacancyFilled', 'team.departure', 'work.stop', 'programme.resolveBlocker'].includes(effect.type))) return false
  if (message.decisionId) return !state.decisions.openIds.includes(message.decisionId)
  return message.priority === 'routine'
}

export function unreadUpdateCount(state: GameState, index: ContentIndex): number {
  return state.inbox.messages.filter((message) => !message.read && !isReferenceMail(state, index, message)).length
}
