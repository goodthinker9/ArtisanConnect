import { InlineDeliveryAddressInput } from '@/types/order';

export interface DeliveryAddressValues {
  fullName: string;
  phoneNumber: string;
  region: string;
  city: string;
  streetAddress: string;
  deliveryInstructions: string;
}

export type DeliveryAddressField = keyof DeliveryAddressValues;

export type DeliveryAddressErrors = Partial<Record<DeliveryAddressField, string>>;

export const DELIVERY_ADDRESS_LIMITS = {
  recipientNameMin: 2,
  recipientNameMax: 120,
  regionMin: 2,
  regionMax: 80,
  cityMin: 2,
  cityMax: 80,
  streetAddressMin: 5,
  streetAddressMax: 250,
  deliveryInstructionsMax: 300,
} as const;

export const BACKEND_PHONE_PATTERN = /^\+?[0-9\s()-]{9,20}$/;

export const INITIAL_DELIVERY_ADDRESS: DeliveryAddressValues = {
  fullName: '',
  phoneNumber: '',
  region: '',
  city: '',
  streetAddress: '',
  deliveryInstructions: '',
};

/**
 * Validates phone numbers using the exact backend schema pattern
 * (`^\+?[0-9\s()-]{9,20}$` after trimming).
 */
export function isReasonablePhoneNumber(rawPhone: string): boolean {
  const trimmed = rawPhone.trim();
  if (!trimmed) return false;
  return BACKEND_PHONE_PATTERN.test(trimmed);
}

export function validateDeliveryAddress(
  values: DeliveryAddressValues
): DeliveryAddressErrors {
  const errors: DeliveryAddressErrors = {};

  const fullName = values.fullName.trim();
  if (!fullName) {
    errors.fullName = 'Recipient full name is required.';
  } else if (fullName.length < DELIVERY_ADDRESS_LIMITS.recipientNameMin) {
    errors.fullName = 'Recipient name must be at least 2 characters.';
  } else if (fullName.length > DELIVERY_ADDRESS_LIMITS.recipientNameMax) {
    errors.fullName = 'Recipient name cannot exceed 120 characters.';
  }

  const phoneNumber = values.phoneNumber.trim();
  if (!phoneNumber) {
    errors.phoneNumber = 'Phone number is required.';
  } else if (!isReasonablePhoneNumber(phoneNumber)) {
    errors.phoneNumber =
      'Phone number must contain 9-20 digits or valid phone characters.';
  }

  const region = values.region.trim();
  if (!region) {
    errors.region = 'Region is required.';
  } else if (region.length < DELIVERY_ADDRESS_LIMITS.regionMin) {
    errors.region = 'Region must be at least 2 characters.';
  } else if (region.length > DELIVERY_ADDRESS_LIMITS.regionMax) {
    errors.region = 'Region cannot exceed 80 characters.';
  }

  const city = values.city.trim();
  if (!city) {
    errors.city = 'City is required.';
  } else if (city.length < DELIVERY_ADDRESS_LIMITS.cityMin) {
    errors.city = 'City must be at least 2 characters.';
  } else if (city.length > DELIVERY_ADDRESS_LIMITS.cityMax) {
    errors.city = 'City cannot exceed 80 characters.';
  }

  const streetAddress = values.streetAddress.trim();
  if (!streetAddress) {
    errors.streetAddress = 'Detailed delivery address is required.';
  } else if (streetAddress.length < DELIVERY_ADDRESS_LIMITS.streetAddressMin) {
    errors.streetAddress = 'Detailed delivery address must be at least 5 characters.';
  } else if (streetAddress.length > DELIVERY_ADDRESS_LIMITS.streetAddressMax) {
    errors.streetAddress = 'Detailed delivery address cannot exceed 250 characters.';
  }

  const deliveryInstructions = values.deliveryInstructions.trim();
  if (deliveryInstructions.length > DELIVERY_ADDRESS_LIMITS.deliveryInstructionsMax) {
    errors.deliveryInstructions = 'Delivery instructions cannot exceed 300 characters.';
  }

  return errors;
}

export function hasValidationErrors(errors: DeliveryAddressErrors): boolean {
  return Object.values(errors).some((msg) => Boolean(msg));
}

export function toInlineDeliveryAddressInput(
  values: DeliveryAddressValues
): InlineDeliveryAddressInput {
  const instructions = values.deliveryInstructions.trim();
  return {
    recipient_name: values.fullName.trim(),
    phone_number: values.phoneNumber.trim(),
    region: values.region.trim(),
    city: values.city.trim(),
    street_address: values.streetAddress.trim(),
    delivery_instructions: instructions.length > 0 ? instructions : null,
  };
}
