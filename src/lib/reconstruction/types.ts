export type ProviderName = "splat3d";

export type CreateJobInput = {
  title: string;
  contentType: string;
  fileSize: number;
  preset: string;
  webhookUrl?: string;
};

export type CreatedJob = { providerJobId: string; uploadUrl: string };

export type ProviderStatus = {
  state: "processing" | "done" | "failed" | "cancelled";
  stage: string | null;
  pct: number | null;
  etaSeconds: number | null;
  error: string | null;
  raw: Record<string, unknown>;
};

export type DownloadedModel = { body: ReadableStream<Uint8Array>; format: string; bytes: number | null };

export interface ReconstructionProvider {
  name: ProviderName;
  createJob(input: CreateJobInput): Promise<CreatedJob>;
  start(providerJobId: string): Promise<void>;
  status(providerJobId: string): Promise<ProviderStatus>;
  download(providerJobId: string): Promise<DownloadedModel>;
  costUsd(preset: string): number;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number | null,
    readonly retryable: boolean,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
