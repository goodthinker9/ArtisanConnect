import { Ionicons } from '@expo/vector-icons';
import { ImageSource } from 'expo-image';

export type CategoryId =
  | 'traditional-clothing'
  | 'handwoven-textiles'
  | 'jewelry'
  | 'pottery-ceramics'
  | 'baskets-weaving'
  | 'leather-crafts'
  | 'paintings-artwork'
  | 'home-decorations';

export interface CategoryItem {
  id: CategoryId;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}

export interface ProductItem {
  id: string;
  name: string;
  artisanName: string;
  priceEtb: number;
  categoryId: CategoryId;
  image: ImageSource;
  imageAlt: string;
  region: string;
  isSample: true;
}

export interface ArtisanItem {
  id: string;
  name: string;
  specialty: string;
  location: string;
  portrait: ImageSource;
  portraitAlt: string;
  isSample: true;
}

export const CATEGORIES: CategoryItem[] = [
  {
    id: 'traditional-clothing',
    label: 'Traditional Clothing',
    icon: 'shirt-outline',
  },
  {
    id: 'handwoven-textiles',
    label: 'Handwoven Textiles',
    icon: 'layers-outline',
  },
  {
    id: 'jewelry',
    label: 'Jewelry',
    icon: 'diamond-outline',
  },
  {
    id: 'pottery-ceramics',
    label: 'Pottery & Ceramics',
    icon: 'cafe-outline',
  },
  {
    id: 'baskets-weaving',
    label: 'Baskets & Weaving',
    icon: 'basket-outline',
  },
  {
    id: 'leather-crafts',
    label: 'Leather Crafts',
    icon: 'briefcase-outline',
  },
  {
    id: 'paintings-artwork',
    label: 'Paintings & Artwork',
    icon: 'color-palette-outline',
  },
  {
    id: 'home-decorations',
    label: 'Home Decorations',
    icon: 'home-outline',
  },
];

export const PROMO_BANNER_IMAGE: ImageSource = require('@/assets/images/crafts/shemane-weaver.jpg');

export const FEATURED_PRODUCTS: ProductItem[] = [
  {
    id: 'prod-netela',
    name: 'Traditional Netela with Tibeb Border',
    artisanName: 'Shiro Meda Guild (Sample)',
    priceEtb: 2850,
    categoryId: 'traditional-clothing',
    image: require('@/assets/images/crafts/netela.jpg'),
    imageAlt: 'Folded white handwoven Ethiopian Netela cotton shawl with geometric Tibeb border',
    region: 'Addis Ababa',
    isSample: true,
  },
  {
    id: 'prod-gabi',
    name: 'Traditional Handwoven Gabi Wrap',
    artisanName: 'Dorze Loom Co-op (Sample)',
    priceEtb: 4200,
    categoryId: 'handwoven-textiles',
    image: require('@/assets/images/crafts/gabi.jpg'),
    imageAlt: 'Thick ivory handwoven Ethiopian Gabi cotton blanket with terracotta Tibeb stripe',
    region: 'Arba Minch',
    isSample: true,
  },
  {
    id: 'prod-kemis',
    name: 'Habesha Kemis — Classic Tibeb',
    artisanName: 'Entoto Weaving Studio (Sample)',
    priceEtb: 8900,
    categoryId: 'traditional-clothing',
    image: require('@/assets/images/crafts/habesha-kemis.jpg'),
    imageAlt: 'White handloom Ethiopian Habesha Kemis dress with forest-green and gold Tibeb embroidery',
    region: 'Addis Ababa',
    isSample: true,
  },
  {
    id: 'prod-jebena',
    name: 'Ethiopian Black Clay Jebena',
    artisanName: 'Kechene Pottery (Sample)',
    priceEtb: 1450,
    categoryId: 'pottery-ceramics',
    image: require('@/assets/images/crafts/jebena.jpg'),
    imageAlt: 'Handmade Ethiopian black clay Jebena coffee pot resting on a woven matot ring',
    region: 'Kechene, Addis Ababa',
    isSample: true,
  },
  {
    id: 'prod-silver-cross',
    name: 'Handcrafted Silver Pendant Cross',
    artisanName: 'Lalibela Silversmiths (Sample)',
    priceEtb: 3600,
    categoryId: 'jewelry',
    image: require('@/assets/images/crafts/silver-cross.jpg'),
    imageAlt: 'Traditional Ethiopian handcrafted silver pendant cross with geometric filigree',
    region: 'Amhara Region',
    isSample: true,
  },
  {
    id: 'prod-mesob',
    name: 'Woven Coiled Grass Mesob Basket',
    artisanName: 'Harar Basketry (Sample)',
    priceEtb: 2950,
    categoryId: 'baskets-weaving',
    image: require('@/assets/images/crafts/mesob.png'),
    imageAlt: 'Colorful handwoven Ethiopian Mesob coiled grass basket with lid',
    region: 'Harar',
    isSample: true,
  },
];

export const SAMPLE_ARTISANS: ArtisanItem[] = [
  {
    id: 'art-tadesse',
    name: 'Tadesse B. (Sample)',
    specialty: 'Shemane Handloom Weaver',
    location: 'Shiro Meda, Addis Ababa',
    portrait: require('@/assets/images/crafts/shemane-weaver.jpg'),
    portraitAlt: 'Sample Ethiopian handloom weaver working on a traditional wooden loom',
    isSample: true,
  },
  {
    id: 'art-tigist',
    name: 'Tigist L. (Sample)',
    specialty: 'Black Clay Jebena Potter',
    location: 'Kechene, Addis Ababa',
    portrait: require('@/assets/images/crafts/artisan-potter.jpg'),
    portraitAlt: 'Sample Ethiopian female potter shaping a black clay jebena coffee pot',
    isSample: true,
  },
  {
    id: 'art-almaz',
    name: 'Almaz K. (Sample)',
    specialty: 'Cotton Spinner & Tibeb',
    location: 'Dorze, Southern Ethiopia',
    portrait: require('@/assets/images/crafts/woman-weaving.jpg'),
    portraitAlt: 'Sample Ethiopian craftswoman spinning cotton thread on a wooden wheel',
    isSample: true,
  },
  {
    id: 'art-selam',
    name: 'Selamawit H. (Sample)',
    specialty: 'Coiled Grass Mesob Weaver',
    location: 'Jugol, Harar',
    portrait: require('@/assets/images/crafts/artisan-basket-weaver.jpg'),
    portraitAlt: 'Sample Ethiopian artisan weaving a colorful coiled grass Mesob basket',
    isSample: true,
  },
];

export const RECENTLY_ADDED_PRODUCTS: ProductItem[] = [
  {
    id: 'recent-leather-pouch',
    name: 'Hand-Tooled Leather Pouch Set',
    artisanName: 'Addis Leather Craft (Sample)',
    priceEtb: 1950,
    categoryId: 'leather-crafts',
    image: require('@/assets/images/crafts/leather.jpg'),
    imageAlt: 'Hand-stitched brown Ethiopian leather zippered pouches',
    region: 'Addis Ababa',
    isSample: true,
  },
  {
    id: 'recent-heritage-painting',
    name: 'Highland Heritage Painting',
    artisanName: 'Gondar Art Collective (Sample)',
    priceEtb: 5400,
    categoryId: 'paintings-artwork',
    image: require('@/assets/images/crafts/painting.jpg'),
    imageAlt: 'Traditional Ethiopian highland narrative painting on canvas',
    region: 'Gondar',
    isSample: true,
  },
  {
    id: 'recent-clay-decor',
    name: 'Artisan Clay & Woven Decor',
    artisanName: 'Gondar Clay Studio (Sample)',
    priceEtb: 1250,
    categoryId: 'home-decorations',
    image: require('@/assets/images/crafts/gondar-pottery.jpg'),
    imageAlt: 'Handmade Ethiopian terracotta figurines and small woven grass baskets',
    region: 'Gondar',
    isSample: true,
  },
  {
    id: 'recent-tibeb-runner',
    name: 'Shemma Cotton Tibeb Runner',
    artisanName: 'Shiro Meda Guild (Sample)',
    priceEtb: 2150,
    categoryId: 'handwoven-textiles',
    image: require('@/assets/images/crafts/netela.jpg'),
    imageAlt: 'Handwoven white cotton textile featuring geometric Ethiopian Tibeb border',
    region: 'Addis Ababa',
    isSample: true,
  },
];

export const ALL_SAMPLE_PRODUCTS: ProductItem[] = [
  ...FEATURED_PRODUCTS,
  ...RECENTLY_ADDED_PRODUCTS,
];

export function formatEtbPrice(amount: number): string {
  return `${amount.toLocaleString('en-US')} ETB`;
}
