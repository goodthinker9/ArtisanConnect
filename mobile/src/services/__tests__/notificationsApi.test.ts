/// <reference types="jest" />

import { apiRequest, ApiError, ApiNetworkError, ApiTimeoutError } from '@/lib/api';
import {
  formatNotificationError,
  getNotificationUnreadCount,
  listNotifications,
  markNotificationRead,
  markNotificationsReadAll,
  NotificationResponseError,
} from '@/services/notificationsApi';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    apiRequest: jest.fn(),
  };
});

const mockedApiRequest = apiRequest as jest.MockedFunction<typeof apiRequest>;

const ACCESS_TOKEN = 'test-access-token';
const NOTIFICATION_ID = '11111111-1111-4111-8111-111111111111';
const ORDER_ID = '22222222-2222-4222-8222-222222222222';

function makeNotification(overrides: Record<string, unknown> = {}) {
  return {
    id: NOTIFICATION_ID,
    notification_type: 'order_status_changed',
    title: 'Order shipped',
    body: 'Your order AC-2026-0001 has been shipped.',
    related_entity_type: 'order',
    related_entity_id: ORDER_ID,
    metadata: { order_id: ORDER_ID, order_reference: 'AC-2026-0001' },
    read_at: null,
    created_at: '2026-01-01T10:00:00.000Z',
    ...overrides,
  };
}

function makePagination(overrides: Record<string, unknown> = {}) {
  return {
    page: 1,
    limit: 20,
    total: 1,
    total_pages: 1,
    ...overrides,
  };
}

function makeListResponse(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      notifications: [makeNotification()],
      pagination: makePagination(),
      ...overrides,
    },
  };
}

beforeEach(() => {
  mockedApiRequest.mockReset();
});

describe('listNotifications', () => {
  it('returns a validated notification list with default paging', async () => {
    const response = makeListResponse();
    mockedApiRequest.mockResolvedValue(response);

    const result = await listNotifications(ACCESS_TOKEN);

    expect(result).toEqual({
      notifications: response.data.notifications,
      pagination: response.data.pagination,
    });
    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/notifications?page=1&limit=20',
      { method: 'GET', accessToken: ACCESS_TOKEN, signal: undefined }
    );
  });

  it('sends page and limit query parameters', async () => {
    mockedApiRequest.mockResolvedValue(makeListResponse());

    await listNotifications(ACCESS_TOKEN, { page: 3, limit: 50 });

    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/notifications?page=3&limit=50',
      expect.objectContaining({ method: 'GET', accessToken: ACCESS_TOKEN })
    );
  });

  it('sends unread=true and unread=false', async () => {
    mockedApiRequest.mockResolvedValue(makeListResponse());

    await listNotifications(ACCESS_TOKEN, { unread: true });
    expect(mockedApiRequest).toHaveBeenLastCalledWith(
      '/api/v1/notifications?page=1&limit=20&unread=true',
      expect.objectContaining({ method: 'GET' })
    );

    await listNotifications(ACCESS_TOKEN, { unread: false });
    expect(mockedApiRequest).toHaveBeenLastCalledWith(
      '/api/v1/notifications?page=1&limit=20&unread=false',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('omits unread when it is undefined', async () => {
    mockedApiRequest.mockResolvedValue(makeListResponse());

    await listNotifications(ACCESS_TOKEN, { page: 2, limit: 10, unread: undefined });

    const path = mockedApiRequest.mock.calls[0][0];
    expect(path).toBe('/api/v1/notifications?page=2&limit=10');
    expect(path).not.toContain('unread');
  });

  it('accepts an empty notification list', async () => {
    const response = makeListResponse({
      notifications: [],
      pagination: makePagination({ total: 0, total_pages: 0 }),
    });
    mockedApiRequest.mockResolvedValue(response);

    const result = await listNotifications(ACCESS_TOKEN);

    expect(result.notifications).toEqual([]);
    expect(result.pagination.total).toBe(0);
  });

  it('rejects a missing or malformed list response', async () => {
    const malformed: unknown[] = [
      null,
      {},
      { data: null },
      { data: { notifications: 'nope', pagination: makePagination() } },
      { data: { notifications: [{ ...makeNotification(), title: '' }], pagination: makePagination() } },
      { data: { notifications: [{ ...makeNotification(), id: 'bad-id' }], pagination: makePagination() } },
      { data: { notifications: [{ ...makeNotification(), metadata: null }], pagination: makePagination() } },
      { data: { notifications: [{ ...makeNotification(), related_entity_id: null }], pagination: makePagination() } },
      { data: { notifications: [{ ...makeNotification(), created_at: 'not-a-date' }], pagination: makePagination() } },
    ];

    for (const candidate of malformed) {
      mockedApiRequest.mockResolvedValueOnce(candidate);
      await expect(listNotifications(ACCESS_TOKEN)).rejects.toBeInstanceOf(
        NotificationResponseError
      );
    }
  });

  it('rejects invalid pagination values', async () => {
    const invalidPagination = [
      undefined,
      { page: 0, limit: 20, total: 1, total_pages: 1 },
      { page: 1, limit: 0, total: 1, total_pages: 1 },
      { page: 1.5, limit: 20, total: 1, total_pages: 1 },
      { page: 1, limit: 20, total: -1, total_pages: 1 },
      { page: 1, limit: 20, total: 1, total_pages: 1.2 },
      { page: '1', limit: 20, total: 1, total_pages: 1 },
    ];

    for (const pagination of invalidPagination) {
      mockedApiRequest.mockResolvedValueOnce(makeListResponse({ pagination }));
      await expect(listNotifications(ACCESS_TOKEN)).rejects.toBeInstanceOf(
        NotificationResponseError
      );
    }
  });
});

describe('getNotificationUnreadCount', () => {
  it('returns a validated unread count', async () => {
    mockedApiRequest.mockResolvedValue({ data: { unread_count: 4 } });

    const result = await getNotificationUnreadCount(ACCESS_TOKEN);

    expect(result).toEqual({ unread_count: 4 });
    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/notifications/unread-count',
      { method: 'GET', accessToken: ACCESS_TOKEN, signal: undefined }
    );
  });

  it('accepts zero', async () => {
    mockedApiRequest.mockResolvedValue({ data: { unread_count: 0 } });
    await expect(getNotificationUnreadCount(ACCESS_TOKEN)).resolves.toEqual({
      unread_count: 0,
    });
  });

  it('rejects an invalid unread count', async () => {
    const invalidResponses: unknown[] = [
      null,
      {},
      { data: null },
      { data: { unread_count: -1 } },
      { data: { unread_count: 1.5 } },
      { data: { unread_count: '2' } },
    ];

    for (const candidate of invalidResponses) {
      mockedApiRequest.mockResolvedValueOnce(candidate);
      await expect(getNotificationUnreadCount(ACCESS_TOKEN)).rejects.toBeInstanceOf(
        NotificationResponseError
      );
    }
  });
});

describe('markNotificationRead', () => {
  it('marks one notification read and returns the notification', async () => {
    const notification = makeNotification({ read_at: '2026-01-02T10:00:00.000Z' });
    mockedApiRequest.mockResolvedValue({ data: { notification } });

    const result = await markNotificationRead(ACCESS_TOKEN, NOTIFICATION_ID);

    expect(result).toEqual({ notification });
    expect(mockedApiRequest).toHaveBeenCalledWith(
      `/api/v1/notifications/${NOTIFICATION_ID}/read`,
      { method: 'PATCH', accessToken: ACCESS_TOKEN, signal: undefined }
    );
  });

  it('trims the notification ID before building the request', async () => {
    const notification = makeNotification();
    mockedApiRequest.mockResolvedValue({ data: { notification } });

    await markNotificationRead(ACCESS_TOKEN, `  ${NOTIFICATION_ID}  `);

    expect(mockedApiRequest).toHaveBeenCalledWith(
      `/api/v1/notifications/${NOTIFICATION_ID}/read`,
      expect.objectContaining({ method: 'PATCH' })
    );
  });

  it.each(['not-a-uuid', '', '   ', '11111111-1111-4111-8111-11111111111z'])(
    'rejects invalid notification ID %p before any request',
    async (badId) => {
      await expect(markNotificationRead(ACCESS_TOKEN, badId)).rejects.toMatchObject({
        name: 'ApiError',
        status: 400,
        code: 'VALIDATION_ERROR',
      });
      expect(mockedApiRequest).not.toHaveBeenCalled();
    }
  );

  it('rejects a malformed mark-read response', async () => {
    const malformed: unknown[] = [
      null,
      {},
      { data: null },
      { data: {} },
      { data: { notification: null } },
      { data: { notification: makeNotification({ id: 'bad' }) } },
      { data: { notification: makeNotification({ notification_type: '' }) } },
    ];

    for (const candidate of malformed) {
      mockedApiRequest.mockResolvedValueOnce(candidate);
      await expect(
        markNotificationRead(ACCESS_TOKEN, NOTIFICATION_ID)
      ).rejects.toBeInstanceOf(NotificationResponseError);
    }
  });
});

describe('markNotificationsReadAll', () => {
  it('marks all notifications read and returns the updated count', async () => {
    mockedApiRequest.mockResolvedValue({ data: { updated_count: 3 } });

    const result = await markNotificationsReadAll(ACCESS_TOKEN);

    expect(result).toEqual({ updated_count: 3 });
    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/notifications/read-all',
      { method: 'PATCH', accessToken: ACCESS_TOKEN, signal: undefined }
    );
  });

  it('rejects an invalid updated count', async () => {
    const invalidResponses: unknown[] = [
      null,
      {},
      { data: null },
      { data: {} },
      { data: { updated_count: -1 } },
      { data: { updated_count: 2.5 } },
      { data: { updated_count: '3' } },
    ];

    for (const candidate of invalidResponses) {
      mockedApiRequest.mockResolvedValueOnce(candidate);
      await expect(markNotificationsReadAll(ACCESS_TOKEN)).rejects.toBeInstanceOf(
        NotificationResponseError
      );
    }
  });
});

describe('HTTP error propagation and formatting', () => {
  it.each([
    [400, 'VALIDATION_ERROR', /invalid/i],
    [401, 'UNAUTHORIZED', /session has expired/i],
    [403, 'ACCOUNT_INACTIVE', /account is not active/i],
    [403, 'FORBIDDEN_ROLE', /do not have permission/i],
    [404, 'NOTIFICATION_NOT_FOUND', /could not be found/i],
    [500, 'INTERNAL_SERVER_ERROR', /server/i],
  ])(
    'propagates HTTP %i %s from the API client and formats a safe message',
    async (status, code, expectedPattern) => {
      const apiError = new ApiError(status, code, 'Raw internal server detail');
      mockedApiRequest.mockRejectedValueOnce(apiError);

      await expect(listNotifications(ACCESS_TOKEN)).rejects.toBe(apiError);

      const message = formatNotificationError(apiError);
      expect(message).toMatch(expectedPattern);
      expect(message).not.toContain('Raw internal server detail');
    }
  );
});

describe('formatNotificationError', () => {
  it('formats malformed response errors', () => {
    const message = formatNotificationError(
      new NotificationResponseError('Internal validation detail')
    );
    expect(message).toMatch(/unexpected response/i);
    expect(message).not.toContain('Internal validation detail');
  });

  it('formats network failures', () => {
    expect(
      formatNotificationError(new ApiNetworkError('Could not reach the ArtisanConnect server.'))
    ).toBe('Could not reach the ArtisanConnect server.');
  });

  it('formats timeouts', () => {
    const message = formatNotificationError(
      new ApiTimeoutError('The request timed out.', 15000)
    );
    expect(message).toMatch(/timed out/i);
  });

  it('formats unknown errors without leaking details', () => {
    const message = formatNotificationError(new Error('secret stack trace details'));
    expect(message).toBe('Could not complete the notification request. Please try again.');
    expect(message).not.toContain('secret');
  });
});

describe('abort signal handling', () => {
  it('passes the caller abort signal to the API client', async () => {
    const controller = new AbortController();
    mockedApiRequest.mockResolvedValue({ data: { unread_count: 1 } });

    await getNotificationUnreadCount(ACCESS_TOKEN, controller.signal);

    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/notifications/unread-count',
      { method: 'GET', accessToken: ACCESS_TOKEN, signal: controller.signal }
    );
  });

  it('propagates a cancellation error from the API client', async () => {
    const controller = new AbortController();
    controller.abort();
    const cancelError = new ApiNetworkError('Request was cancelled.');
    mockedApiRequest.mockRejectedValueOnce(cancelError);

    await expect(
      listNotifications(ACCESS_TOKEN, {}, controller.signal)
    ).rejects.toBe(cancelError);
    expect(formatNotificationError(cancelError)).toBe('Request was cancelled.');
  });
});
