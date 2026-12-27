import { apiRequest, ApiError, ApiNetworkError, ApiTimeoutError } from '@/lib/api';
import {
  NotificationMarkReadData,
  NotificationMarkReadResponse,
  NotificationPagination,
  NotificationRecord,
  NotificationUnreadCountData,
  NotificationUnreadCountResponse,
  NotificationsListData,
  NotificationsListResponse,
  NotificationsMarkAllReadData,
  NotificationsMarkAllReadResponse,
} from '@/types/notification';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export class NotificationResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotificationResponseError';
  }
}

export interface ListNotificationsParams {
  page?: number;
  limit?: number;
  unread?: boolean;
}

function normalizePositiveInt(value: unknown, fallback: number, max?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
    return fallback;
  }
  const normalized = Math.floor(value);
  if (max !== undefined) {
    return Math.min(normalized, max);
  }
  return normalized;
}

function buildNotificationsQueryString(params: ListNotificationsParams = {}): string {
  const page = normalizePositiveInt(params.page, DEFAULT_PAGE);
  const limit = normalizePositiveInt(params.limit, DEFAULT_LIMIT, MAX_LIMIT);
  const parts: string[] = [
    `page=${encodeURIComponent(String(page))}`,
    `limit=${encodeURIComponent(String(limit))}`,
  ];

  if (typeof params.unread === 'boolean') {
    parts.push(`unread=${params.unread ? 'true' : 'false'}`);
  }

  return `?${parts.join('&')}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

function isDateString(value: unknown): value is string {
  return isNonEmptyString(value) && !Number.isNaN(Date.parse(value));
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isValidPagination(value: unknown): value is NotificationPagination {
  if (!isRecord(value)) return false;
  const { page, limit, total, total_pages } = value;
  return (
    typeof page === 'number' &&
    Number.isInteger(page) &&
    page >= 1 &&
    typeof limit === 'number' &&
    Number.isInteger(limit) &&
    limit >= 1 &&
    isNonNegativeInteger(total) &&
    isNonNegativeInteger(total_pages)
  );
}

function isValidNotificationRecord(value: unknown): value is NotificationRecord {
  if (!isRecord(value)) return false;

  const relatedType = value.related_entity_type;
  const relatedId = value.related_entity_id;
  const hasRelatedType = relatedType !== null;
  const hasRelatedId = relatedId !== null;

  if (hasRelatedType !== hasRelatedId) {
    return false;
  }

  return (
    isUuid(value.id) &&
    isNonEmptyString(value.notification_type) &&
    isNonEmptyString(value.title) &&
    isNonEmptyString(value.body) &&
    (relatedType === null || isNonEmptyString(relatedType)) &&
    (relatedId === null || isUuid(relatedId)) &&
    isRecord(value.metadata) &&
    (value.read_at === null || isDateString(value.read_at)) &&
    isDateString(value.created_at)
  );
}

function assertNotificationListResponse(
  candidate: unknown
): NotificationsListData {
  if (!isRecord(candidate) || !isRecord(candidate.data)) {
    throw new NotificationResponseError(
      'Notifications API returned an invalid list response.'
    );
  }

  const data = candidate.data;
  if (
    !Array.isArray(data.notifications) ||
    !data.notifications.every(isValidNotificationRecord) ||
    !isValidPagination(data.pagination)
  ) {
    throw new NotificationResponseError(
      'Notifications API returned an invalid list payload.'
    );
  }

  return {
    notifications: data.notifications,
    pagination: data.pagination,
  };
}

function assertUnreadCountResponse(candidate: unknown): NotificationUnreadCountData {
  if (!isRecord(candidate) || !isRecord(candidate.data)) {
    throw new NotificationResponseError(
      'Notifications API returned an invalid unread count response.'
    );
  }

  const unreadCount = candidate.data.unread_count;
  if (!isNonNegativeInteger(unreadCount)) {
    throw new NotificationResponseError(
      'Notifications API returned an invalid unread count payload.'
    );
  }

  return { unread_count: unreadCount };
}

function assertMarkReadResponse(candidate: unknown): NotificationMarkReadData {
  if (!isRecord(candidate) || !isRecord(candidate.data)) {
    throw new NotificationResponseError(
      'Notifications API returned an invalid mark-read response.'
    );
  }

  const notification = candidate.data.notification;
  if (!isValidNotificationRecord(notification)) {
    throw new NotificationResponseError(
      'Notifications API returned an invalid mark-read payload.'
    );
  }

  return { notification };
}

function assertMarkAllReadResponse(
  candidate: unknown
): NotificationsMarkAllReadData {
  if (!isRecord(candidate) || !isRecord(candidate.data)) {
    throw new NotificationResponseError(
      'Notifications API returned an invalid mark-all-read response.'
    );
  }

  const updatedCount = candidate.data.updated_count;
  if (!isNonNegativeInteger(updatedCount)) {
    throw new NotificationResponseError(
      'Notifications API returned an invalid mark-all-read payload.'
    );
  }

  return { updated_count: updatedCount };
}

export function formatNotificationError(error: unknown): string {
  if (error instanceof NotificationResponseError) {
    return 'The notification service returned an unexpected response. Please try again.';
  }

  if (error instanceof ApiTimeoutError) {
    return 'The request to the ArtisanConnect server timed out. Please try again.';
  }

  if (error instanceof ApiNetworkError) {
    return error.message || 'Could not reach the ArtisanConnect server.';
  }

  if (error instanceof ApiError) {
    if (error.status === 401 || error.code === 'UNAUTHORIZED' || error.code === 'INVALID_TOKEN') {
      return 'Your session has expired. Please sign in again to view notifications.';
    }
    if (error.code === 'ACCOUNT_INACTIVE') {
      return 'Your account is not active. Contact support for help.';
    }
    if (error.status === 403) {
      return 'You do not have permission to access notifications.';
    }
    if (error.status === 404 || error.code === 'NOTIFICATION_NOT_FOUND') {
      return 'This notification could not be found.';
    }
    if (error.status === 400 || error.code === 'VALIDATION_ERROR') {
      return 'The notification request was invalid. Please try again.';
    }
    if (error.status >= 500) {
      return 'Something went wrong on the server while processing your notification request. Please try again.';
    }
    return 'Could not complete the notification request. Please try again.';
  }

  return 'Could not complete the notification request. Please try again.';
}

export async function listNotifications(
  accessToken: string,
  params: ListNotificationsParams = {},
  signal?: AbortSignal
): Promise<NotificationsListData> {
  const queryString = buildNotificationsQueryString(params);
  const response = await apiRequest<NotificationsListResponse>(
    `/api/v1/notifications${queryString}`,
    {
      method: 'GET',
      accessToken,
      signal,
    }
  );

  return assertNotificationListResponse(response);
}

export async function getNotificationUnreadCount(
  accessToken: string,
  signal?: AbortSignal
): Promise<NotificationUnreadCountData> {
  const response = await apiRequest<NotificationUnreadCountResponse>(
    '/api/v1/notifications/unread-count',
    {
      method: 'GET',
      accessToken,
      signal,
    }
  );

  return assertUnreadCountResponse(response);
}

export async function markNotificationRead(
  accessToken: string,
  notificationId: string,
  signal?: AbortSignal
): Promise<NotificationMarkReadData> {
  const trimmedId = typeof notificationId === 'string' ? notificationId.trim() : '';
  if (!UUID_REGEX.test(trimmedId)) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Notification ID must be a valid UUID.'
    );
  }

  const response = await apiRequest<NotificationMarkReadResponse>(
    `/api/v1/notifications/${encodeURIComponent(trimmedId)}/read`,
    {
      method: 'PATCH',
      accessToken,
      signal,
    }
  );

  return assertMarkReadResponse(response);
}

export async function markNotificationsReadAll(
  accessToken: string,
  signal?: AbortSignal
): Promise<NotificationsMarkAllReadData> {
  const response = await apiRequest<NotificationsMarkAllReadResponse>(
    '/api/v1/notifications/read-all',
    {
      method: 'PATCH',
      accessToken,
      signal,
    }
  );

  return assertMarkAllReadResponse(response);
}
