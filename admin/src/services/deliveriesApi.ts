import { ApiError, ApiNetworkError, apiRequest } from '../lib/api';
import {
  AdminDeliveryAssignResult,
  AdminDeliveryCancelResult,
  AdminDeliveryCompleteResult,
  AdminDeliveryEventResult,
  AdminDeliveryReopenResult,
  AssignDeliveryInput,
  CancelDeliveryInput,
  CompleteDeliveryInput,
  ReopenDeliveryInput,
  RecordDeliveryEventInput,
} from '../types/order';

export function formatDeliveryError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return error.message || 'Administrator privileges are required.';
    }
    if (error.status === 404) {
      return error.message || 'Delivery not found.';
    }
    if (error.status === 409) {
      return error.message || 'This delivery action conflicts with the current state.';
    }
    if (error.status === 400 && error.code === 'VALIDATION_ERROR') {
      if (Array.isArray(error.details)) {
        const messages = error.details
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const msg = (item as { message?: unknown }).message;
            return typeof msg === 'string' && msg.trim().length > 0 ? msg.trim() : null;
          })
          .filter((msg): msg is string => msg !== null);
        if (messages.length > 0) {
          return messages.join(' ');
        }
      }
    }
    return error.message || 'Could not complete the delivery request.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not complete the delivery request.';
}

export async function assignAdminDelivery(
  orderId: string,
  input: AssignDeliveryInput,
  signal?: AbortSignal
): Promise<AdminDeliveryAssignResult> {
  const result = await apiRequest<AdminDeliveryAssignResult>(
    `/api/v1/admin/orders/${encodeURIComponent(orderId)}/delivery/assign`,
    {
      method: 'POST',
      body: input,
      signal,
    }
  );

  if (!result || typeof result.delivery_id !== 'string') {
    throw new Error('Admin deliveries API returned an unexpected assignment response.');
  }

  return result;
}

export async function recordAdminDeliveryEvent(
  deliveryId: string,
  input: RecordDeliveryEventInput,
  signal?: AbortSignal
): Promise<AdminDeliveryEventResult> {
  const result = await apiRequest<AdminDeliveryEventResult>(
    `/api/v1/admin/deliveries/${encodeURIComponent(deliveryId)}/events`,
    {
      method: 'POST',
      body: input,
      signal,
    }
  );

  if (!result || typeof result.event_id !== 'string') {
    throw new Error('Admin deliveries API returned an unexpected event response.');
  }

  return result;
}

export async function completeAdminDelivery(
  deliveryId: string,
  input: CompleteDeliveryInput,
  signal?: AbortSignal
): Promise<AdminDeliveryCompleteResult> {
  const result = await apiRequest<AdminDeliveryCompleteResult>(
    `/api/v1/admin/deliveries/${encodeURIComponent(deliveryId)}/complete`,
    {
      method: 'POST',
      body: input,
      signal,
    }
  );

  if (!result || typeof result.delivery_id !== 'string') {
    throw new Error('Admin deliveries API returned an unexpected completion response.');
  }

  return result;
}

export async function cancelAdminDelivery(
  deliveryId: string,
  input: CancelDeliveryInput,
  signal?: AbortSignal
): Promise<AdminDeliveryCancelResult> {
  const result = await apiRequest<AdminDeliveryCancelResult>(
    `/api/v1/admin/deliveries/${encodeURIComponent(deliveryId)}/cancel`,
    {
      method: 'POST',
      body: input,
      signal,
    }
  );

  if (!result || typeof result.delivery_id !== 'string') {
    throw new Error('Admin deliveries API returned an unexpected cancellation response.');
  }

  return result;
}

export async function reopenAdminDelivery(
  deliveryId: string,
  input: ReopenDeliveryInput,
  signal?: AbortSignal
): Promise<AdminDeliveryReopenResult> {
  const result = await apiRequest<AdminDeliveryReopenResult>(
    `/api/v1/admin/deliveries/${encodeURIComponent(deliveryId)}/reopen`,
    {
      method: 'POST',
      body: input,
      signal,
    }
  );

  if (!result || typeof result.delivery_id !== 'string') {
    throw new Error('Admin deliveries API returned an unexpected reopen response.');
  }

  return result;
}
