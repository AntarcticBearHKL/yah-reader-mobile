export interface BridgeRequest {
  method?: 'GET' | 'POST';
  body?: unknown;
  headers?: Record<string, string>;
  referrer?: string;
  timeoutMs?: number;
}

export interface BridgeResponse {
  status: number;
  text: string;
}

export interface WebViewHostHandle {
  request(path: string, init?: BridgeRequest): Promise<BridgeResponse>;
  cookie(name: string): Promise<string | undefined>;
  cookies(): Promise<Record<string, string>>;
  refreshSession(): Promise<void>;
  loadLoginPage(): Promise<void>;
  startLogin(): Promise<void>;
  refreshLoginQr(): Promise<boolean>;
  loadShelf(): void;
  reload(): void;
  upscaleQr(dataUrl: string, size?: number): Promise<string>;
  isReady(): boolean;
}

export class BridgeError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'BridgeError';
    this.status = status;
  }
}
