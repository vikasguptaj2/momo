import type { SessionStatus, WorkspacePreview, WorkspaceStartResult } from './types.js';

export interface WorkRequest {
  presetId?: string;
  taskId?: string;
  runId?: string;
}

export interface WorkContext {
  runId: string;
  presetId: string;
  presetName: string;
  sessionId: string;
  taskId: string | null;
  taskTitle: string;
  projectId: string | null;
  nextStep: string | null;
  status: SessionStatus;
  actualSeconds: number;
  breakMinutes?: number;
}

export interface WorkPreview extends WorkspacePreview {
  token: string | null;
  runId: string;
  resuming: boolean;
  nextStep: string | null;
  projectName: string | null;
}

export interface WorkAPI {
  latestWork(runId?: string): Promise<WorkContext | null>;
  prepareWork(input: WorkRequest & { presetId: string }): Promise<WorkPreview>;
  confirmWork(token: string): Promise<WorkspaceStartResult & { presetId: string; resuming: boolean }>;
  pickWorkspaceFile(): Promise<string | null>;
}
