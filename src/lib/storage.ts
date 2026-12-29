import { clearAllAttachments } from './fileStore';
import { getSecureItem, setSecureItem, removeSecureItem, wipeSecureStorage } from './secureLocalStore';
import type {
  ChatMessage,
  Contact,
  GroupMessage,
  PendingAliasRecord,
  PendingGroupInvite,
  SeloGroup,
  UserIdentity,
} from '../types';

const IDENTITY_KEY = 'selo_identity_v1';
const CONTACTS_KEY = 'selo_contacts_v1';
const MESSAGES_KEY = 'selo_messages_v1';
const GROUPS_KEY = 'selo_groups_v1';
const GROUP_MESSAGES_KEY = 'selo_group_messages_v1';
const PENDING_GROUP_INVITES_KEY = 'selo_pending_group_invites_v1';
const BLOCKED_GROUPS_KEY = 'selo_blocked_groups_v1';
const OUTBOX_KEY = 'selo_outbox_v1';
const OUTBOX_HANDSHAKES_KEY = 'selo_outbox_handshakes_v1';
const SEARCHABLE_KEY = 'selo_searchable_v1';
const PENDING_ALIASES_KEY = 'selo_pending_aliases_v1';
const REVOKED_PEERS_KEY = 'selo_revoked_peers_v1';

export interface QueuedOutboxItem {
  id: string;
  toPeerId: string;
  ciphertext: string;
  iv: string;
  timestamp: number;
  toTargetId?: string;
  sealedEnvelope?: string;
  kind?: 'chat' | 'control';
  silent?: boolean;
}

export function loadIdentity(): UserIdentity | null {
  try {
    const raw = getSecureItem(IDENTITY_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UserIdentity;
  } catch {
    return null;
  }
}

export function saveIdentity(identity: UserIdentity): void {
  setSecureItem(IDENTITY_KEY, JSON.stringify(identity));
}

export function loadContacts(): Contact[] {
  try {
    const raw = getSecureItem(CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Contact[]) : [];
  } catch {
    return [];
  }
}

export function saveContacts(contacts: Contact[]): void {
  setSecureItem(CONTACTS_KEY, JSON.stringify(contacts));
}

export function loadMessages(): ChatMessage[] {
  try {
    const raw = getSecureItem(MESSAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as ChatMessage[]).map((m) => {
      const t = m.transport as string;
      if (t === 'acoustic') return { ...m, transport: 'offline-packet' as const };
      if (t === 'stego-png') return { ...m, transport: 'local-network' as const };
      return m;
    });
  } catch {
    return [];
  }
}

export function saveMessages(messages: ChatMessage[]): void {
  setSecureItem(MESSAGES_KEY, JSON.stringify(messages));
}

export function loadGroups(): SeloGroup[] {
  try {
    const raw = getSecureItem(GROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SeloGroup[]) : [];
  } catch {
    return [];
  }
}

export function saveGroups(groups: SeloGroup[]): void {
  setSecureItem(GROUPS_KEY, JSON.stringify(groups));
}

export function loadGroupMessages(): GroupMessage[] {
  try {
    const raw = getSecureItem(GROUP_MESSAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GroupMessage[]) : [];
  } catch {
    return [];
  }
}

export function saveGroupMessages(groupMessages: GroupMessage[]): void {
  setSecureItem(GROUP_MESSAGES_KEY, JSON.stringify(groupMessages.slice(-1000)));
}

export function loadPendingGroupInvites(): PendingGroupInvite[] {
  try {
    const raw = getSecureItem(PENDING_GROUP_INVITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingGroupInvite[]) : [];
  } catch {
    return [];
  }
}

export function savePendingGroupInvites(invites: PendingGroupInvite[]): void {
  setSecureItem(PENDING_GROUP_INVITES_KEY, JSON.stringify(invites.slice(-50)));
}

export function loadBlockedGroupIds(): string[] {
  try {
    const raw = getSecureItem(BLOCKED_GROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function saveBlockedGroupIds(groupIds: string[]): void {
  try {
    const unique = Array.from(new Set(groupIds.filter((x) => typeof x === 'string' && x.length > 0))).slice(-300);
    setSecureItem(BLOCKED_GROUPS_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage restriction
  }
}

export function loadOutbox(): QueuedOutboxItem[] {
  try {
    const raw = getSecureItem(OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedOutboxItem[]) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(items: QueuedOutboxItem[]): void {
  setSecureItem(OUTBOX_KEY, JSON.stringify(items));
}

export function loadPendingOutboxHandshakes(): string[] {
  try {
    const raw = getSecureItem(OUTBOX_HANDSHAKES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function savePendingOutboxHandshakes(peerIds: string[]): void {
  setSecureItem(OUTBOX_HANDSHAKES_KEY, JSON.stringify(peerIds));
}

export function loadSearchablePreference(): boolean {
  try {
    const raw = localStorage.getItem(SEARCHABLE_KEY);
    if (raw === null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function saveSearchablePreference(searchable: boolean): void {
  localStorage.setItem(SEARCHABLE_KEY, searchable ? '1' : '0');
}

export function loadPendingAliases(): PendingAliasRecord[] {
  try {
    const raw = getSecureItem(PENDING_ALIASES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingAliasRecord[]) : [];
  } catch {
    return [];
  }
}

export function savePendingAliases(aliases: PendingAliasRecord[]): void {
  setSecureItem(PENDING_ALIASES_KEY, JSON.stringify(aliases.slice(-50)));
}

export function loadRevokedPeers(): string[] {
  try {
    const raw = getSecureItem(REVOKED_PEERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function saveRevokedPeers(peerIds: string[]): void {
  try {
    const unique = Array.from(new Set(peerIds.filter((x) => typeof x === 'string' && x.length > 0))).slice(-200);
    setSecureItem(REVOKED_PEERS_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage restriction
  }
}

export function wipeAllLocalData(): void {
  wipeSecureStorage();
  try {
    localStorage.clear();
  } catch {
    localStorage.removeItem(IDENTITY_KEY);
    localStorage.removeItem(CONTACTS_KEY);
    localStorage.removeItem(MESSAGES_KEY);
    localStorage.removeItem(GROUPS_KEY);
    localStorage.removeItem(GROUP_MESSAGES_KEY);
    localStorage.removeItem(PENDING_GROUP_INVITES_KEY);
    localStorage.removeItem(BLOCKED_GROUPS_KEY);
    localStorage.removeItem(OUTBOX_KEY);
    localStorage.removeItem(OUTBOX_HANDSHAKES_KEY);
    localStorage.removeItem(SEARCHABLE_KEY);
    localStorage.removeItem(PENDING_ALIASES_KEY);
    localStorage.removeItem(REVOKED_PEERS_KEY);
    localStorage.removeItem('selo_notifications_enabled_v1');
    localStorage.removeItem('selo_blind_push_enabled_v1');
    localStorage.removeItem('selo_pin_lock_v1');
    removeSecureItem('selo_pin_lock_v1');
    localStorage.removeItem('selo_search_history_v1');
  }
  try {
    sessionStorage.clear();
  } catch {
    // Ignore storage errors
  }
  void clearAllAttachments();
}

