export type LiveSession = {
  pid: number;
  sessionId: string;
  cwd: string;
  status: string;
  updatedAt: number;
};

export type ProjectEntry = {
  providerId: string;
  dirName: string;
  absPath: string;
  displayPath: string;
  totalBytes: number;
  sessionCount: number;
  lastMtimeMs: number;
  ageDays: number;
  liveSessions: LiveSession[];
};

export type PeripheralBucket = {
  providerId: string;
  name: string;
  path: string;
  eligibleFiles: number;
  eligibleBytes: number;
};

export type DeleteOutcome = {
  deletedFiles: number;
  deletedBytes: number;
  skipped: string[];
};

export interface Provider {
  id: string;
  label: string;
  rootDir: string;
  scanProjects(): Promise<ProjectEntry[]>;
  scanPeripherals(minAgeDays: number): Promise<PeripheralBucket[]>;
  deleteProject(entry: ProjectEntry): Promise<void>;
  deletePeripheral(bucket: PeripheralBucket, minAgeDays: number): Promise<DeleteOutcome>;
  isInstalled(): boolean;
}
