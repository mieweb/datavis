/**
 * SuperChat compatibility types.
 *
 * Reply threading (`SuperChatMessage.parentId`, the `threaded` /
 * `defaultCollapsed` props) and nested sub-conversations
 * (`SuperChatConversation.children`) come from mieweb/ui#648, which is not in a
 * released `@mieweb/ui` yet. Typing them here lets DataVis build against the
 * published package. SuperChat versions without them ignore the extra fields,
 * so rooms still render, just without reply trees or date-bucket sub-lists.
 *
 * Delete this module once DataVis depends on a `@mieweb/ui` release that
 * ships those types, and import from `@mieweb/ui/components/SuperChat` again.
 */

import type { ComponentType } from 'react';
import {
  SuperChat as BaseSuperChat,
  SuperChatInbox as BaseSuperChatInbox,
  type SuperChatConversation,
  type SuperChatInboxProps,
  type SuperChatMessage,
  type SuperChatProps,
} from '@mieweb/ui/components/SuperChat';

/** A message that may reply to another message in the same thread. */
export type ChatMessage = SuperChatMessage & { parentId?: string };

/** A conversation whose messages may be threaded and that may nest sub-conversations. */
export type ChatConversation = SuperChatConversation & {
  thread: ChatMessage[];
  children?: ChatConversation[];
};

interface ThreadingProps {
  /** Render replies as a collapsible tree (`undefined` lets SuperChat detect it). */
  threaded?: boolean;
  /** Start reply threads collapsed. */
  defaultCollapsed?: boolean;
}

export const SuperChat = BaseSuperChat as ComponentType<SuperChatProps & ThreadingProps>;
export const SuperChatInbox = BaseSuperChatInbox as ComponentType<SuperChatInboxProps & ThreadingProps>;
