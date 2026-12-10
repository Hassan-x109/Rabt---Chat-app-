import type { ChatMessage, DeliveryReceiptState, ParticipantRecord } from '../types/chat.ts';

export function computeMessageDeliveryState(
  message: Pick<ChatMessage, 'status' | 'senderId' | 'sentAt'>,
  participants: Pick<ParticipantRecord, 'userId' | 'lastDeliveredAt' | 'lastReadAt'>[]
): DeliveryReceiptState {
  if (message.status === 'SCHEDULED') {
    return 'SCHEDULED';
  }

  const recipients = participants.filter((p) => p.userId !== message.senderId);
  if (recipients.length === 0 || !message.sentAt) {
    return 'SENT';
  }

  const sentMs = message.sentAt.getTime();
  const allRead = recipients.every((r) => r.lastReadAt && r.lastReadAt.getTime() >= sentMs);
  if (allRead) {
    return 'READ';
  }

  const allDelivered = recipients.every((r) => r.lastDeliveredAt && r.lastDeliveredAt.getTime() >= sentMs);
  if (allDelivered) {
    return 'DELIVERED';
  }

  return 'SENT';
}

export function getPolymorphicMessagePreview(
  message: Pick<ChatMessage, 'kind' | 'content' | 'deleted'>
): string {
  if (message.deleted) {
    return 'This message was deleted';
  }
  switch (message.kind) {
    case 'IMAGE':
      return '📷 Photo';
    case 'AUDIO':
      return '🎤 Audio';
    case 'SYSTEM':
    case 'TEXT':
    default:
      return message.content;
  }
}
