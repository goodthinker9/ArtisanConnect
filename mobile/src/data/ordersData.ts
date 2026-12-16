import { ImageSource } from 'expo-image';

import { ALL_SAMPLE_PRODUCTS } from '@/data/homeData';

export type OrderStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled';

export type OrderFilterKey = 'all' | 'active' | 'completed' | 'cancelled';

export type PaymentStatus =
  | 'Sample — Awaiting Confirmation'
  | 'Sample — Paid via Chapa (Demo)'
  | 'Sample — Refunded / Cancelled';

export interface OrderItemEntry {
  productId: string;
  productName: string;
  productImage: ImageSource;
  artisanName: string;
  selectedVariations: Record<string, string>;
  quantity: number;
  unitPriceEtb: number;
}

export interface OrderDeliveryAddress {
  recipientName: string;
  phoneNumber: string;
  region: string;
  city: string;
  streetAddress: string;
}

export interface SampleOrder {
  id: string;
  reference: string;
  orderDate: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  deliveryAddress: OrderDeliveryAddress;
  items: OrderItemEntry[];
  totalQuantity: number;
  subtotalEtb: number;
  cancellationReason?: string;
  isSample: true;
}

export const ORDER_TIMELINE_STAGES: OrderStatus[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
];

export const ORDER_FILTERS: { key: OrderFilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];

const ACTIVE_STATUSES: OrderStatus[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
];

function buildOrderItem(
  productId: string,
  quantity: number,
  selectedVariations: Record<string, string> = {}
): OrderItemEntry {
  const product = ALL_SAMPLE_PRODUCTS.find((p) => p.id === productId);
  if (!product) {
    throw new Error(`Missing sample product for order item: ${productId}`);
  }
  return {
    productId: product.id,
    productName: product.name,
    productImage: product.image,
    artisanName: product.artisanName,
    selectedVariations,
    quantity,
    unitPriceEtb: product.priceEtb,
  };
}

function createSampleOrder(params: {
  id: string;
  reference: string;
  orderDate: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  deliveryAddress: OrderDeliveryAddress;
  items: OrderItemEntry[];
  cancellationReason?: string;
}): SampleOrder {
  const totalQuantity = params.items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotalEtb = params.items.reduce(
    (sum, item) => sum + item.unitPriceEtb * item.quantity,
    0
  );

  return {
    ...params,
    totalQuantity,
    subtotalEtb,
    isSample: true,
  };
}

export const SAMPLE_ORDERS: SampleOrder[] = [
  createSampleOrder({
    id: 'ord-1046',
    reference: 'AC-SAMPLE-1046',
    orderDate: 'Dec 15, 2026',
    status: 'Pending',
    paymentStatus: 'Sample — Awaiting Confirmation',
    deliveryAddress: {
      recipientName: 'Mekdes Tadesse (Sample)',
      phoneNumber: '+251 91 000 1046',
      region: 'Addis Ababa',
      city: 'Bole',
      streetAddress: 'Cameroon Street, Sample Residence 14',
    },
    items: [
      buildOrderItem('prod-kemis', 1, {
        size: 'M',
        'trim-color': 'Forest Green & Gold',
      }),
      buildOrderItem('prod-netela', 1, {
        'tibeb-color': 'Terracotta & Forest Green',
      }),
    ],
  }),
  createSampleOrder({
    id: 'ord-1045',
    reference: 'AC-SAMPLE-1045',
    orderDate: 'Dec 14, 2026',
    status: 'Confirmed',
    paymentStatus: 'Sample — Paid via Chapa (Demo)',
    deliveryAddress: {
      recipientName: 'Dawit Alemayehu (Sample)',
      phoneNumber: '+251 91 000 1045',
      region: 'Addis Ababa',
      city: 'Yeka',
      streetAddress: 'Signal Area, Sample Building 8',
    },
    items: [
      buildOrderItem('prod-gabi', 1, {
        'border-style': 'Terracotta Geometric',
      }),
    ],
  }),
  createSampleOrder({
    id: 'ord-1044',
    reference: 'AC-SAMPLE-1044',
    orderDate: 'Dec 12, 2026',
    status: 'Processing',
    paymentStatus: 'Sample — Paid via Chapa (Demo)',
    deliveryAddress: {
      recipientName: 'Hanna Bekele (Sample)',
      phoneNumber: '+251 91 000 1044',
      region: 'Oromia',
      city: 'Adama',
      streetAddress: 'Kebele 04, Sample Street 22',
    },
    items: [
      buildOrderItem('prod-mesob', 1, {
        'basket-size': 'Large (48 cm)',
      }),
      buildOrderItem('prod-jebena', 2),
    ],
  }),
  createSampleOrder({
    id: 'ord-1043',
    reference: 'AC-SAMPLE-1043',
    orderDate: 'Dec 10, 2026',
    status: 'Shipped',
    paymentStatus: 'Sample — Paid via Chapa (Demo)',
    deliveryAddress: {
      recipientName: 'Yonas Girma (Sample)',
      phoneNumber: '+251 91 000 1043',
      region: 'Amhara',
      city: 'Bahir Dar',
      streetAddress: 'Lake Tana Boulevard, Sample House 5',
    },
    items: [
      buildOrderItem('prod-silver-cross', 1, {
        'design-style': 'Lalibela Lattice',
        'cord-option': 'Black Silk Cord',
      }),
    ],
  }),
  createSampleOrder({
    id: 'ord-1042',
    reference: 'AC-SAMPLE-1042',
    orderDate: 'Dec 05, 2026',
    status: 'Delivered',
    paymentStatus: 'Sample — Paid via Chapa (Demo)',
    deliveryAddress: {
      recipientName: 'Sara Tesfaye (Sample)',
      phoneNumber: '+251 91 000 1042',
      region: 'Sidama',
      city: 'Hawassa',
      streetAddress: 'Piassa District, Sample Lane 9',
    },
    items: [
      buildOrderItem('recent-leather-pouch', 2, {
        'leather-tone': 'Warm Chestnut',
      }),
    ],
  }),
  createSampleOrder({
    id: 'ord-1041',
    reference: 'AC-SAMPLE-1041',
    orderDate: 'Dec 02, 2026',
    status: 'Cancelled',
    paymentStatus: 'Sample — Refunded / Cancelled',
    deliveryAddress: {
      recipientName: 'Bereket Haile (Sample)',
      phoneNumber: '+251 91 000 1041',
      region: 'Addis Ababa',
      city: 'Kirkos',
      streetAddress: 'Meskel Flower Road, Sample Apt 3B',
    },
    items: [buildOrderItem('recent-heritage-painting', 1)],
    cancellationReason: 'Cancelled at sample customer request prior to dispatch.',
  }),
];

export function filterOrders(
  orders: SampleOrder[],
  filterKey: OrderFilterKey
): SampleOrder[] {
  switch (filterKey) {
    case 'active':
      return orders.filter((order) => ACTIVE_STATUSES.includes(order.status));
    case 'completed':
      return orders.filter((order) => order.status === 'Delivered');
    case 'cancelled':
      return orders.filter((order) => order.status === 'Cancelled');
    case 'all':
    default:
      return orders;
  }
}

export function getOrderById(orderId: string): SampleOrder | undefined {
  return SAMPLE_ORDERS.find((order) => order.id === orderId);
}
