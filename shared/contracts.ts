export type Role = 'agent' | 'admin';

/** An administrator stays an administrator. Any other value, including a missing role, is an agent. */
export function canonicalRole(value: unknown): Role {
  return value === 'admin' ? 'admin' : 'agent';
}

export interface SessionCredentials {
  signedInAs: string;
  role: Role;
  username: string;
  password: string;
  supportNumber: string;
  countryCode: string;
  recordCalls: boolean;
}

export interface CallRecord {
  uuid: string;
  from: string | null;
  to: string | null;
  direction: string;
  status: string;
  startedAt: string;
  updatedAt?: string;
  answeredAt: string | null;
  endedAt: string | null;
  hangupCause: string | null;
  durationSec: number | null;
  recordingUrl?: string;
  recordingId?: string | null;
  recordingSeconds?: number;
}

export interface ContactFields {
  name: string;
  number: string;
  company: string;
  notes: string;
}

export interface Contact extends ContactFields {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export type PhoneLineAction = 'claim' | 'watch' | 'takeover' | 'release';
export type PhoneLineState = 'active' | 'standby' | 'waiting' | 'disconnect';

export interface UserSummary {
  id: string;
  username: string;
  role: Role;
  createdAt: string | null;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  passwordSetBy: string;
  locked: boolean;
  lockedUntil: string | null;
}

export interface AuditEntry {
  id: string;
  at: string;
  user: string;
}

export interface LoginEntry extends AuditEntry {
  role: string;
  event: string;
  device: string;
  ip: string;
}

export interface ContactEntry extends AuditEntry {
  action: string;
  contactId: string;
  name: string;
  detail: string;
}

export interface DownloadEstimate {
  calls: number;
  recordings: number;
  bytes: number;
  free: number | null;
  enoughSpace: boolean;
  error: string | null;
}

export interface DownloadArchive {
  id: string;
  filename: string;
  bytes: number;
  expiresAt: string;
  recordings: number;
  failures: { uuid: string; reason: string }[];
  ttlMinutes: number;
}
