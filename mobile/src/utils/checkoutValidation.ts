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

export const INITIAL_DELIVERY_ADDRESS: DeliveryAddressValues = {
  fullName: '',
  phoneNumber: '',
  region: '',
  city: '',
  streetAddress: '',
  deliveryInstructions: '',
};

/**
 * Validates phone numbers flexibly (accepting local 09/07 formats, +251, or
 * international digits) without tying validation to a single carrier.
 */
export function isReasonablePhoneNumber(rawPhone: string): boolean {
  const trimmed = rawPhone.trim();
  if (!trimmed) return false;
  const normalized = trimmed.replace(/[\s()-]/g, '');
  return /^\+?[0-9]{9,15}$/.test(normalized);
}

export function validateDeliveryAddress(
  values: DeliveryAddressValues
): DeliveryAddressErrors {
  const errors: DeliveryAddressErrors = {};

  if (!values.fullName.trim()) {
    errors.fullName = 'Recipient full name is required.';
  } else if (values.fullName.trim().length < 2) {
    errors.fullName = 'Please enter at least 2 characters for the recipient name.';
  }

  if (!values.phoneNumber.trim()) {
    errors.phoneNumber = 'Phone number is required.';
  } else if (!isReasonablePhoneNumber(values.phoneNumber)) {
    errors.phoneNumber =
      'Enter a valid phone number (9–15 digits, e.g. 0912345678 or +251 91 234 5678).';
  }

  if (!values.region.trim()) {
    errors.region = 'Region is required.';
  }

  if (!values.city.trim()) {
    errors.city = 'City is required.';
  }

  if (!values.streetAddress.trim()) {
    errors.streetAddress = 'Detailed delivery address is required.';
  } else if (values.streetAddress.trim().length < 5) {
    errors.streetAddress = 'Please provide a more specific delivery address.';
  }

  return errors;
}

export function hasValidationErrors(errors: DeliveryAddressErrors): boolean {
  return Object.values(errors).some((msg) => Boolean(msg));
}
