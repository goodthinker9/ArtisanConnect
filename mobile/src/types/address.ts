export interface AddressRecord {
  id: string;
  user_id: string;
  label: string | null;
  recipient_name: string;
  phone_number: string;
  region: string;
  city: string;
  street_address: string;
  delivery_instructions: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateAddressInput {
  label?: string | null;
  recipient_name: string;
  phone_number: string;
  region: string;
  city: string;
  street_address: string;
  delivery_instructions?: string | null;
  is_default?: boolean;
}

export interface UpdateAddressInput {
  label?: string | null;
  recipient_name?: string;
  phone_number?: string;
  region?: string;
  city?: string;
  street_address?: string;
  delivery_instructions?: string | null;
  is_default?: boolean;
}

export interface AddressListData {
  addresses: AddressRecord[];
}

export interface AddressItemData {
  address: AddressRecord;
}

export interface DeleteAddressData {
  deleted: true;
  id: string;
}
