import { apiRequest, ApiError, ApiNetworkError } from '@/lib/api';
import {
  AddressItemData,
  AddressListData,
  AddressRecord,
  CreateAddressInput,
  DeleteAddressData,
  UpdateAddressInput,
} from '@/types/address';

function assertAddressRecord(candidate: unknown): AddressRecord {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Addresses API returned an unexpected address payload.');
  }
  const address = candidate as Partial<AddressRecord>;
  if (
    typeof address.id !== 'string' ||
    typeof address.recipient_name !== 'string' ||
    typeof address.phone_number !== 'string' ||
    typeof address.region !== 'string' ||
    typeof address.city !== 'string' ||
    typeof address.street_address !== 'string' ||
    typeof address.is_default !== 'boolean'
  ) {
    throw new Error('Addresses API returned an invalid address record.');
  }
  return address as AddressRecord;
}

export function formatAddressError(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return error.message;
  }

  if (error instanceof ApiError) {
    if (error.status === 401 || error.code === 'UNAUTHORIZED' || error.code === 'INVALID_TOKEN') {
      return 'Your session has expired. Please sign in again to manage saved addresses.';
    }
    if (error.code === 'ACCOUNT_INACTIVE') {
      return 'Your account is not active. Contact support for help.';
    }
    if (error.code === 'ADDRESS_NOT_FOUND' || error.status === 404) {
      return 'This delivery address could not be found.';
    }
    if (error.code === 'VALIDATION_ERROR' || error.status === 400) {
      return error.message || 'Please check your delivery address details.';
    }
    if (error.status >= 500) {
      return 'Something went wrong on the server while saving your address. Please try again.';
    }
    return error.message || 'Could not complete address request.';
  }

  return 'Could not complete address request.';
}

export async function listAddresses(
  accessToken: string,
  signal?: AbortSignal
): Promise<AddressRecord[]> {
  const response = await apiRequest<{ data: AddressListData }>('/api/v1/addresses', {
    method: 'GET',
    accessToken,
    signal,
  });

  if (!response?.data || !Array.isArray(response.data.addresses)) {
    throw new Error('Addresses API returned an invalid addresses list.');
  }

  return response.data.addresses.map(assertAddressRecord);
}

export async function getAddress(
  accessToken: string,
  addressId: string,
  signal?: AbortSignal
): Promise<AddressRecord> {
  const response = await apiRequest<{ data: AddressItemData }>(
    `/api/v1/addresses/${encodeURIComponent(addressId.trim())}`,
    {
      method: 'GET',
      accessToken,
      signal,
    }
  );

  return assertAddressRecord(response?.data?.address);
}

export async function createAddress(
  accessToken: string,
  input: CreateAddressInput,
  signal?: AbortSignal
): Promise<AddressRecord> {
  const body: CreateAddressInput = {
    recipient_name: input.recipient_name.trim(),
    phone_number: input.phone_number.trim(),
    region: input.region.trim(),
    city: input.city.trim(),
    street_address: input.street_address.trim(),
    ...(input.label !== undefined
      ? { label: input.label === null ? null : input.label.trim() }
      : {}),
    ...(input.delivery_instructions !== undefined
      ? {
          delivery_instructions:
            input.delivery_instructions === null
              ? null
              : input.delivery_instructions.trim(),
        }
      : {}),
    ...(input.is_default !== undefined ? { is_default: input.is_default } : {}),
  };

  const response = await apiRequest<{ data: AddressItemData }>('/api/v1/addresses', {
    method: 'POST',
    body,
    accessToken,
    signal,
  });

  return assertAddressRecord(response?.data?.address);
}

export async function updateAddress(
  accessToken: string,
  addressId: string,
  input: UpdateAddressInput,
  signal?: AbortSignal
): Promise<AddressRecord> {
  const body: UpdateAddressInput = {
    ...(input.label !== undefined
      ? { label: input.label === null ? null : input.label.trim() }
      : {}),
    ...(input.recipient_name !== undefined
      ? { recipient_name: input.recipient_name.trim() }
      : {}),
    ...(input.phone_number !== undefined
      ? { phone_number: input.phone_number.trim() }
      : {}),
    ...(input.region !== undefined ? { region: input.region.trim() } : {}),
    ...(input.city !== undefined ? { city: input.city.trim() } : {}),
    ...(input.street_address !== undefined
      ? { street_address: input.street_address.trim() }
      : {}),
    ...(input.delivery_instructions !== undefined
      ? {
          delivery_instructions:
            input.delivery_instructions === null
              ? null
              : input.delivery_instructions.trim(),
        }
      : {}),
    ...(input.is_default !== undefined ? { is_default: input.is_default } : {}),
  };

  const response = await apiRequest<{ data: AddressItemData }>(
    `/api/v1/addresses/${encodeURIComponent(addressId.trim())}`,
    {
      method: 'PATCH',
      body,
      accessToken,
      signal,
    }
  );

  return assertAddressRecord(response?.data?.address);
}

export async function deleteAddress(
  accessToken: string,
  addressId: string,
  signal?: AbortSignal
): Promise<DeleteAddressData> {
  const response = await apiRequest<{ data: DeleteAddressData }>(
    `/api/v1/addresses/${encodeURIComponent(addressId.trim())}`,
    {
      method: 'DELETE',
      accessToken,
      signal,
    }
  );

  if (response?.data?.deleted !== true || typeof response?.data?.id !== 'string') {
    throw new Error('Addresses API returned an invalid delete response.');
  }

  return response.data;
}
