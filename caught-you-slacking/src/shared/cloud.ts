export type CloudCommand =
  | { type: 'status' | 'sync' }
  | { type: 'enable'; enabled: boolean }
  | { type: 'resolve'; kind: string; id: string; revision: number; mutation: string; use: 'local' | 'remote' }
  | { type: 'avatar'; action: 'choose' | 'remove' | 'load' };

export interface CloudConflict {
  kind: string;
  id: string;
  revision: number;
  mutation: string;
  local: string;
  localIssue?: string;
  remote: string;
}

export interface CloudBlockedRecord {
  kind: string;
  id: string;
  reason: string;
}

export interface CloudStatus {
  enabled: boolean;
  syncing: boolean;
  lastSync: string | null;
  pending: number;
  blocked: CloudBlockedRecord[];
  conflicts: CloudConflict[];
  issue: string | null;
  avatar?: string | null;
}
