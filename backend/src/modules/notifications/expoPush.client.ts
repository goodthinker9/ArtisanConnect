import { AppError } from '../../utils/errors';

export const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_PUSH_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
export const EXPO_PUSH_MAX_BATCH_SIZE = 100;
export const EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE = 1000;
export const EXPO_PUSH_MAX_MESSAGE_BYTES = 4096;

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export interface ExpoPushMessage {
  to: string;
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ExpoPushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: Record<string, unknown>;
}

export interface ExpoPushSendResult {
  tickets: ExpoPushTicket[];
  data: ExpoPushTicket[];
  errors?: Array<{ code?: string; message?: string }>;
  httpStatus: number;
}

export interface ExpoPushReceipt {
  status: 'ok' | 'error';
  message?: string;
  details?: Record<string, unknown>;
}

export interface ExpoPushReceiptsResult {
  receipts: Record<string, ExpoPushReceipt>;
  data: Record<string, ExpoPushReceipt>;
  errors?: Array<{ code?: string; message?: string }>;
  httpStatus: number;
}

export interface ExpoPushClientOptions {
  accessToken?: string;
  endpoint?: string;
  receiptsEndpoint?: string;
  baseUrl?: string;
  url?: string;
  pushUrl?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

export function isExpoPushToken(token: string): boolean {
  return (
    typeof token === 'string' &&
    /^(Expo|Exponent)PushToken\[[^\]]+\]$/.test(token)
  );
}

export function validateExpoPushMessage(message: ExpoPushMessage): void {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    throw new AppError(400, 'INVALID_EXPO_PUSH_MESSAGE', 'Push message must be an object.');
  }

  if (typeof message.to !== 'string' || !isExpoPushToken(message.to)) {
    throw new AppError(400, 'INVALID_EXPO_PUSH_TOKEN', 'Invalid Expo push token.');
  }

  const serialized = JSON.stringify(message);
  if (Buffer.byteLength(serialized, 'utf8') > EXPO_PUSH_MAX_MESSAGE_BYTES) {
    throw new AppError(
      400,
      'EXPO_PUSH_MESSAGE_TOO_BIG',
      'Push message exceeds the 4096-byte limit.'
    );
  }
}

function resolveEndpoint(options: ExpoPushClientOptions): string {
  return (
    options.endpoint ||
    options.baseUrl ||
    options.url ||
    options.pushUrl ||
    EXPO_PUSH_SEND_URL
  );
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  );
}

export class ExpoPushClient {
  private readonly accessToken?: string;
  private readonly endpoint: string;
  private readonly receiptsEndpoint: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(options: ExpoPushClientOptions = {}) {
    this.accessToken = options.accessToken?.trim() || undefined;
    this.endpoint = resolveEndpoint(options).trim();
    this.receiptsEndpoint = (options.receiptsEndpoint || EXPO_PUSH_RECEIPTS_URL).trim();
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async getReceipts(ticketIds: string[]): Promise<ExpoPushReceiptsResult> {
    if (!Array.isArray(ticketIds)) {
      throw new AppError(400, 'INVALID_EXPO_RECEIPT_BATCH', 'Ticket IDs must be an array.');
    }

    const normalizedIds: string[] = [];
    const seen = new Set<string>();
    for (const rawId of ticketIds) {
      if (typeof rawId !== 'string' || rawId.trim().length === 0 || rawId.trim().length > 255) {
        throw new AppError(400, 'INVALID_EXPO_TICKET_ID', 'Invalid Expo push ticket ID.');
      }
      const id = rawId.trim();
      if (!seen.has(id)) {
        seen.add(id);
        normalizedIds.push(id);
      }
    }

    if (normalizedIds.length === 0) {
      return { receipts: {}, data: {}, httpStatus: 200 };
    }

    const chunks: string[][] = [];
    for (let i = 0; i < normalizedIds.length; i += EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE) {
      chunks.push(normalizedIds.slice(i, i + EXPO_PUSH_MAX_RECEIPT_BATCH_SIZE));
    }

    const allReceipts: Record<string, ExpoPushReceipt> = {};
    const allErrors: Array<{ code?: string; message?: string }> = [];
    let lastHttpStatus = 200;

    for (const chunk of chunks) {
      const result = await this.fetchReceiptsChunk(chunk);
      Object.assign(allReceipts, result.receipts);
      if (result.errors) {
        allErrors.push(...result.errors);
      }
      lastHttpStatus = result.httpStatus;
    }

    return {
      receipts: allReceipts,
      data: allReceipts,
      ...(allErrors.length > 0 ? { errors: allErrors } : {}),
      httpStatus: lastHttpStatus,
    };
  }

  private async fetchReceiptsChunk(ticketIds: string[]): Promise<ExpoPushReceiptsResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      };

      if (this.accessToken) {
        headers.Authorization = `Bearer ${this.accessToken}`;
      }

      const response = await this.fetchImpl(this.receiptsEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ids: ticketIds }),
        signal: controller.signal,
      });

      let parsed: unknown;
      try {
        parsed = await response.json();
      } catch {
        throw new AppError(
          502,
          'EXPO_PUSH_MALFORMED_RESPONSE',
          'Expo push receipt service returned a malformed response.'
        );
      }

      const record =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;

      const rawErrors = Array.isArray(record?.errors) ? record.errors : [];
      const errors = rawErrors
        .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
        .map((item) => {
          const value = item as Record<string, unknown>;
          return {
            ...(typeof value.code === 'string' ? { code: value.code } : {}),
            ...(typeof value.message === 'string' ? { message: value.message } : {}),
          };
        });

      if (!response.ok) {
        throw new AppError(
          response.status >= 400 && response.status <= 599 ? response.status : 502,
          'EXPO_PUSH_HTTP_ERROR',
          'Expo push receipt service could not complete the request.',
          errors.length > 0 ? { errors } : undefined
        );
      }

      const rawData = record?.data;
      if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
        throw new AppError(
          502,
          'EXPO_PUSH_MALFORMED_RESPONSE',
          'Expo push receipt service returned an invalid receipts payload.'
        );
      }

      const receipts: Record<string, ExpoPushReceipt> = {};
      for (const [ticketId, rawReceipt] of Object.entries(rawData as Record<string, unknown>)) {
        receipts[ticketId] = normalizeReceipt(rawReceipt);
      }

      return {
        receipts,
        data: receipts,
        ...(errors.length > 0 ? { errors } : {}),
        httpStatus: response.status,
      };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (isAbortError(err)) {
        throw new AppError(504, 'EXPO_PUSH_TIMEOUT', 'Expo push receipt request timed out.');
      }
      throw new AppError(502, 'EXPO_PUSH_NETWORK_ERROR', 'Unable to reach Expo push receipt service.');
    } finally {
      clearTimeout(timer);
    }
  }

  async sendMessages(messages: ExpoPushMessage[]): Promise<ExpoPushSendResult> {
    if (!Array.isArray(messages)) {
      throw new AppError(400, 'INVALID_EXPO_PUSH_BATCH', 'Push messages must be an array.');
    }

    for (const message of messages) {
      validateExpoPushMessage(message);
    }

    const chunks: ExpoPushMessage[][] = [];
    for (let i = 0; i < messages.length; i += EXPO_PUSH_MAX_BATCH_SIZE) {
      chunks.push(messages.slice(i, i + EXPO_PUSH_MAX_BATCH_SIZE));
    }

    const allTickets: ExpoPushTicket[] = [];
    const allErrors: Array<{ code?: string; message?: string }> = [];
    let lastHttpStatus = 200;

    for (const chunk of chunks) {
      const result = await this.sendChunk(chunk);
      allTickets.push(...result.tickets);
      if (result.errors) {
        allErrors.push(...result.errors);
      }
      lastHttpStatus = result.httpStatus;
    }

    return {
      tickets: allTickets,
      data: allTickets,
      ...(allErrors.length > 0 ? { errors: allErrors } : {}),
      httpStatus: lastHttpStatus,
    };
  }

  private async sendChunk(messages: ExpoPushMessage[]): Promise<ExpoPushSendResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      };

      if (this.accessToken) {
        headers.Authorization = `Bearer ${this.accessToken}`;
      }

      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(messages),
        signal: controller.signal,
      });

      let parsed: unknown;
      try {
        parsed = await response.json();
      } catch {
        throw new AppError(
          502,
          'EXPO_PUSH_MALFORMED_RESPONSE',
          'Expo push service returned a malformed response.'
        );
      }

      const record =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;

      const rawErrors = Array.isArray(record?.errors) ? record.errors : [];
      const errors = rawErrors
        .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
        .map((item) => {
          const value = item as Record<string, unknown>;
          return {
            ...(typeof value.code === 'string' ? { code: value.code } : {}),
            ...(typeof value.message === 'string' ? { message: value.message } : {}),
          };
        });

      const rawData = record?.data;
      const tickets: ExpoPushTicket[] = Array.isArray(rawData)
        ? rawData.map(normalizeTicket)
        : rawData && typeof rawData === 'object' && !Array.isArray(rawData)
          ? [normalizeTicket(rawData)]
          : [];

      if (!response.ok) {
        throw new AppError(
          response.status >= 400 && response.status <= 599 ? response.status : 502,
          'EXPO_PUSH_HTTP_ERROR',
          'Expo push service could not complete the request.',
          errors.length > 0 ? { errors } : undefined
        );
      }

      if (tickets.length === 0 && messages.length > 0) {
        throw new AppError(
          502,
          'EXPO_PUSH_MALFORMED_RESPONSE',
          'Expo push service returned no push tickets.'
        );
      }

      return {
        tickets,
        data: tickets,
        ...(errors.length > 0 ? { errors } : {}),
        httpStatus: response.status,
      };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (isAbortError(err)) {
        throw new AppError(504, 'EXPO_PUSH_TIMEOUT', 'Expo push request timed out.');
      }
      throw new AppError(502, 'EXPO_PUSH_NETWORK_ERROR', 'Unable to reach Expo push service.');
    } finally {
      clearTimeout(timer);
    }
  }
}

function normalizeTicket(value: unknown): ExpoPushTicket {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError(
      502,
      'EXPO_PUSH_MALFORMED_RESPONSE',
      'Expo push service returned an invalid push ticket.'
    );
  }

  const record = value as Record<string, unknown>;
  const status = record.status;
  if (status !== 'ok' && status !== 'error') {
    throw new AppError(
      502,
      'EXPO_PUSH_MALFORMED_RESPONSE',
      'Expo push service returned an invalid push ticket status.'
    );
  }

  const ticket: ExpoPushTicket = { status };
  if (typeof record.id === 'string') {
    ticket.id = record.id;
  }
  if (typeof record.message === 'string') {
    ticket.message = record.message;
  }
  if (record.details && typeof record.details === 'object' && !Array.isArray(record.details)) {
    ticket.details = record.details as Record<string, unknown>;
  }
  return ticket;
}

function normalizeReceipt(value: unknown): ExpoPushReceipt {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError(
      502,
      'EXPO_PUSH_MALFORMED_RESPONSE',
      'Expo push service returned an invalid push receipt.'
    );
  }

  const record = value as Record<string, unknown>;
  const status = record.status;
  if (status !== 'ok' && status !== 'error') {
    throw new AppError(
      502,
      'EXPO_PUSH_MALFORMED_RESPONSE',
      'Expo push service returned an invalid push receipt status.'
    );
  }

  const receipt: ExpoPushReceipt = { status };
  if (typeof record.message === 'string') {
    receipt.message = record.message;
  }
  if (record.details && typeof record.details === 'object' && !Array.isArray(record.details)) {
    receipt.details = record.details as Record<string, unknown>;
  }
  return receipt;
}

export function createExpoPushClient(
  options: ExpoPushClientOptions = {}
): ExpoPushClient {
  return new ExpoPushClient(options);
}
