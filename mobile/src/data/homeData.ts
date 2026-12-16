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

export interface ProductGalleryImage {
  id: string;
  source: ImageSource;
  alt: string;
}

export interface ProductVariationOption {
  id: string;
  label: string;
  available: boolean;
}

export interface ProductVariationGroup {
  id: string;
  name: string;
  required: boolean;
  options: ProductVariationOption[];
}

export interface ProductSpecification {
  label: string;
  value: string;
}

export interface ProductItem {
  id: string;
  name: string;
  artisanId: string;
  artisanName: string;
  priceEtb: number;
  categoryId: CategoryId;
  image: ImageSource;
  images: ProductGalleryImage[];
  imageAlt: string;
  region: string;
  description: string;
  materials: string[];
  craftsmanship: string;
  origin: string;
  specifications: ProductSpecification[];
  variationGroups?: ProductVariationGroup[];
  stockQuantity: number;
  isHandmade: true;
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

const EXTRA_SAMPLE_ARTISANS: ArtisanItem[] = [
  {
    id: 'art-lalibela-silver',
    name: 'Lalibela Silversmiths (Sample)',
    specialty: 'Traditional Silver Filigree',
    location: 'Lalibela, Amhara Region',
    portrait: require('@/assets/images/crafts/silver-cross.jpg'),
    portraitAlt: 'Sample Ethiopian silver cross craftsmanship',
    isSample: true,
  },
  {
    id: 'art-addis-leather',
    name: 'Addis Leather Craft (Sample)',
    specialty: 'Hand-Tooled Leatherwork',
    location: 'Addis Ababa, Ethiopia',
    portrait: require('@/assets/images/crafts/leather.jpg'),
    portraitAlt: 'Sample Ethiopian hand-stitched leather goods',
    isSample: true,
  },
  {
    id: 'art-gondar-art',
    name: 'Gondar Art Collective (Sample)',
    specialty: 'Highland Narrative Painting',
    location: 'Gondar, Amhara Region',
    portrait: require('@/assets/images/crafts/painting.jpg'),
    portraitAlt: 'Sample Ethiopian traditional highland painting',
    isSample: true,
  },
];

export const ALL_SAMPLE_ARTISANS: ArtisanItem[] = [
  ...SAMPLE_ARTISANS,
  ...EXTRA_SAMPLE_ARTISANS,
];

export const FEATURED_PRODUCTS: ProductItem[] = [
  {
    id: 'prod-netela',
    name: 'Traditional Netela with Tibeb Border',
    artisanId: 'art-tadesse',
    artisanName: 'Shiro Meda Guild (Sample)',
    priceEtb: 2850,
    categoryId: 'traditional-clothing',
    image: require('@/assets/images/crafts/netela.jpg'),
    images: [
      {
        id: 'netela-1',
        source: require('@/assets/images/crafts/netela.jpg'),
        alt: 'Folded white handwoven Ethiopian Netela cotton shawl with geometric Tibeb border',
      },
      {
        id: 'netela-2',
        source: require('@/assets/images/crafts/shemane-weaver.jpg'),
        alt: 'Traditional Ethiopian shemane handloom weaving cotton warp threads',
      },
      {
        id: 'netela-3',
        source: require('@/assets/images/crafts/woman-weaving.jpg'),
        alt: 'Hand-spun Ethiopian cotton thread prepared on a traditional wooden wheel',
      },
    ],
    imageAlt: 'Folded white handwoven Ethiopian Netela cotton shawl with geometric Tibeb border',
    region: 'Addis Ababa',
    description:
      'Lightweight, breathable two-layer Ethiopian Netela shawl woven from hand-spun cotton and finished with an authentic geometric Tibeb border and hand-knotted fringe.',
    materials: [
      '100% hand-spun Ethiopian cotton (shemma)',
      'Dyed cotton and metallic-tone Tibeb weave threads',
    ],
    craftsmanship:
      'Handwoven on a traditional wooden pit loom by Shiro Meda weavers using fine double-gauze cotton and traditional Tibeb pattern inlays.',
    origin: 'Shiro Meda, Addis Ababa, Ethiopia',
    specifications: [
      { label: 'Garment Type', value: 'Traditional Netela Shawl' },
      { label: 'Weave', value: 'Lightweight double-layer shemma' },
      { label: 'Care', value: 'Gentle cold hand wash, line dry in shade' },
    ],
    variationGroups: [
      {
        id: 'tibeb-color',
        name: 'Tibeb Border Color',
        required: true,
        options: [
          { id: 'terracotta-green', label: 'Terracotta & Forest Green', available: true },
          { id: 'ivory-gold', label: 'Ivory & Antique Gold', available: true },
          { id: 'crimson-emerald', label: 'Crimson & Emerald', available: false },
        ],
      },
    ],
    stockQuantity: 8,
    isHandmade: true,
    isSample: true,
  },
  {
    id: 'prod-gabi',
    name: 'Traditional Handwoven Gabi Wrap',
    artisanId: 'art-almaz',
    artisanName: 'Dorze Loom Co-op (Sample)',
    priceEtb: 4200,
    categoryId: 'handwoven-textiles',
    image: require('@/assets/images/crafts/gabi.jpg'),
    images: [
      {
        id: 'gabi-1',
        source: require('@/assets/images/crafts/gabi.jpg'),
        alt: 'Thick ivory handwoven Ethiopian Gabi cotton blanket with terracotta Tibeb stripe',
      },
      {
        id: 'gabi-2',
        source: require('@/assets/images/crafts/woman-weaving.jpg'),
        alt: 'Hand-spinning natural cotton yarn for thick Ethiopian Gabi cloth',
      },
      {
        id: 'gabi-3',
        source: require('@/assets/images/crafts/shemane-weaver.jpg'),
        alt: 'Artisan weaving wide Ethiopian cotton cloth on a wooden loom',
      },
    ],
    imageAlt: 'Thick ivory handwoven Ethiopian Gabi cotton blanket with terracotta Tibeb stripe',
    region: 'Arba Minch',
    description:
      'Warm, substantial four-ply Ethiopian Gabi cotton wrap crafted for cool highland evenings, finished with twisted cotton tassels and a classic woven border stripe.',
    materials: [
      'Heavyweight hand-spun natural Ethiopian cotton',
      'Earth-toned woven border yarn',
    ],
    craftsmanship:
      'Woven by Dorze textile artisans in thick four-layer folds for natural warmth, durability, and soft drape.',
    origin: 'Dorze Highlands, Arba Minch, Ethiopia',
    specifications: [
      { label: 'Textile Type', value: 'Four-ply Traditional Gabi' },
      { label: 'Finish', value: 'Hand-twisted cotton fringe' },
      { label: 'Care', value: 'Hand wash cold with mild soap' },
    ],
    variationGroups: [
      {
        id: 'border-style',
        name: 'Border Style',
        required: true,
        options: [
          { id: 'terracotta-geometric', label: 'Terracotta Geometric', available: true },
          { id: 'natural-ivory', label: 'Natural Ivory Stripe', available: true },
          { id: 'charcoal-gold', label: 'Charcoal & Gold', available: false },
        ],
      },
    ],
    stockQuantity: 5,
    isHandmade: true,
    isSample: true,
  },
  {
    id: 'prod-kemis',
    name: 'Habesha Kemis — Classic Tibeb',
    artisanId: 'art-tadesse',
    artisanName: 'Entoto Weaving Studio (Sample)',
    priceEtb: 8900,
    categoryId: 'traditional-clothing',
    image: require('@/assets/images/crafts/habesha-kemis.jpg'),
    images: [
      {
        id: 'kemis-1',
        source: require('@/assets/images/crafts/habesha-kemis.jpg'),
        alt: 'White handloom Ethiopian Habesha Kemis dress with forest-green and gold Tibeb embroidery',
      },
      {
        id: 'kemis-2',
        source: require('@/assets/images/crafts/netela.jpg'),
        alt: 'Matching handwoven Ethiopian cotton Tibeb border detail',
      },
    ],
    imageAlt: 'White handloom Ethiopian Habesha Kemis dress with forest-green and gold Tibeb embroidery',
    region: 'Addis Ababa',
    description:
      'Full-length handwoven Ethiopian Habesha Kemis gown tailored from crisp white shemma cotton, featuring geometric Tibeb woven bands across the bodice, cuffs, and hem.',
    materials: [
      'Handwoven white Ethiopian cotton (shemma)',
      'Forest-green, terracotta, and gold Tibeb woven trim',
    ],
    craftsmanship:
      'Loom-woven cotton panels joined and tailored by hand with a matching woven waist sash and traditional geometric Tibeb bands.',
    origin: 'Addis Ababa, Ethiopia',
    specifications: [
      { label: 'Style', value: 'Traditional Habesha Kemis' },
      { label: 'Length', value: 'Ankle-length with waist sash' },
      { label: 'Care', value: 'Dry clean or gentle cold hand wash' },
    ],
    variationGroups: [
      {
        id: 'size',
        name: 'Size',
        required: true,
        options: [
          { id: 's', label: 'S', available: true },
          { id: 'm', label: 'M', available: true },
          { id: 'l', label: 'L', available: false },
          { id: 'xl', label: 'XL', available: true },
        ],
      },
      {
        id: 'trim-color',
        name: 'Tibeb Trim',
        required: true,
        options: [
          { id: 'forest-gold', label: 'Forest Green & Gold', available: true },
          { id: 'terracotta-ivory', label: 'Terracotta & Ivory', available: true },
        ],
      },
    ],
    stockQuantity: 4,
    isHandmade: true,
    isSample: true,
  },
  {
    id: 'prod-jebena',
    name: 'Ethiopian Black Clay Jebena',
    artisanId: 'art-tigist',
    artisanName: 'Kechene Pottery (Sample)',
    priceEtb: 1450,
    categoryId: 'pottery-ceramics',
    image: require('@/assets/images/crafts/jebena.jpg'),
    images: [
      {
        id: 'jebena-1',
        source: require('@/assets/images/crafts/jebena.jpg'),
        alt: 'Handmade Ethiopian black clay Jebena coffee pot resting on a woven matot ring',
      },
      {
        id: 'jebena-2',
        source: require('@/assets/images/crafts/artisan-potter.jpg'),
        alt: 'Ethiopian potter hand-burnishing a black clay Jebena coffee pot',
      },
    ],
    imageAlt: 'Handmade Ethiopian black clay Jebena coffee pot resting on a woven matot ring',
    region: 'Kechene, Addis Ababa',
    description:
      'Traditional Ethiopian coffee ceremony Jebena hand-coiled from dark highland clay, pebble-burnished to a satin sheen, and etched with subtle geometric shoulder markings.',
    materials: [
      'Natural Ethiopian dark clay',
      'Woven straw matot base ring',
    ],
    craftsmanship:
      'Hand-built without a wheel, smoothed with river stones, and open-pit fired in Kechene for authentic Ethiopian buna ceremonies.',
    origin: 'Kechene, Addis Ababa, Ethiopia',
    specifications: [
      { label: 'Capacity', value: 'Approx. 6–8 demitasse cups' },
      { label: 'Included', value: 'Clay Jebena & woven matot stand' },
      { label: 'Note', value: 'Season with water before first use' },
    ],
    stockQuantity: 9,
    isHandmade: true,
    isSample: true,
  },
  {
    id: 'prod-silver-cross',
    name: 'Handcrafted Silver Pendant Cross',
    artisanId: 'art-lalibela-silver',
    artisanName: 'Lalibela Silversmiths (Sample)',
    priceEtb: 3600,
    categoryId: 'jewelry',
    image: require('@/assets/images/crafts/silver-cross.jpg'),
    images: [
      {
        id: 'cross-1',
        source: require('@/assets/images/crafts/silver-cross.jpg'),
        alt: 'Traditional Ethiopian handcrafted silver pendant cross with geometric filigree',
      },
    ],
    imageAlt: 'Traditional Ethiopian handcrafted silver pendant cross with geometric filigree',
    region: 'Amhara Region',
    description:
      'Traditional Ethiopian cross pendant crafted using lost-wax casting and hand-engraved geometric dot motifs inspired by historic highland metalwork.',
    materials: [
      'Hand-cast silver-alloy metalwork',
      'Optional black silk cord',
    ],
    craftsmanship:
      'Cast using the traditional lost-wax method and individually filed and chased by hand for crisp lattice openings.',
    origin: 'Amhara Region, Ethiopia',
    specifications: [
      { label: 'Motif', value: 'Highland Geometric Cross' },
      { label: 'Finish', value: 'Hand-burnished matte silver' },
    ],
    variationGroups: [
      {
        id: 'design-style',
        name: 'Design Style',
        required: true,
        options: [
          { id: 'amhara-filigree', label: 'Amhara Filigree', available: true },
          { id: 'lalibela-lattice', label: 'Lalibela Lattice', available: true },
        ],
      },
      {
        id: 'cord-option',
        name: 'Cord Option',
        required: false,
        options: [
          { id: 'black-silk', label: 'Black Silk Cord', available: true },
          { id: 'silver-chain', label: 'Silver Link Chain', available: false },
        ],
      },
    ],
    stockQuantity: 6,
    isHandmade: true,
    isSample: true,
  },
  {
    id: 'prod-mesob',
    name: 'Woven Coiled Grass Mesob Basket',
    artisanId: 'art-selam',
    artisanName: 'Harar Basketry (Sample)',
    priceEtb: 2950,
    categoryId: 'baskets-weaving',
    image: require('@/assets/images/crafts/mesob.png'),
    images: [
      {
        id: 'mesob-1',
        source: require('@/assets/images/crafts/mesob.png'),
        alt: 'Colorful handwoven Ethiopian Mesob coiled grass basket with lid',
      },
      {
        id: 'mesob-2',
        source: require('@/assets/images/crafts/artisan-basket-weaver.jpg'),
        alt: 'Harar basket weaver coiling dyed natural reeds into a Mesob',
      },
    ],
    imageAlt: 'Colorful handwoven Ethiopian Mesob coiled grass basket with lid',
    region: 'Harar',
    description:
      'Vibrant hand-coiled Ethiopian Mesob serving and storage basket woven from natural highland grasses and brightly dyed reeds with a fitted conical lid.',
    materials: [
      'Natural Ethiopian sedge and highland grass',
      'Dyed reed wrapping',
    ],
    craftsmanship:
      'Tightly coiled and stitched row by row using an awl in traditional Harari geometric color bands.',
    origin: 'Jugol, Harar, Ethiopia',
    specifications: [
      { label: 'Style', value: 'Lidded Coiled Mesob' },
      { label: 'Care', value: 'Wipe clean with a dry cloth' },
    ],
    variationGroups: [
      {
        id: 'basket-size',
        name: 'Basket Size',
        required: true,
        options: [
          { id: 'medium', label: 'Medium (38 cm)', available: true },
          { id: 'large', label: 'Large (48 cm)', available: true },
        ],
      },
    ],
    stockQuantity: 7,
    isHandmade: true,
    isSample: true,
  },
];

export const RECENTLY_ADDED_PRODUCTS: ProductItem[] = [
  {
    id: 'recent-leather-pouch',
    name: 'Hand-Tooled Leather Pouch Set',
    artisanId: 'art-addis-leather',
    artisanName: 'Addis Leather Craft (Sample)',
    priceEtb: 1950,
    categoryId: 'leather-crafts',
    image: require('@/assets/images/crafts/leather.jpg'),
    images: [
      {
        id: 'leather-1',
        source: require('@/assets/images/crafts/leather.jpg'),
        alt: 'Hand-stitched brown Ethiopian leather zippered pouches',
      },
    ],
    imageAlt: 'Hand-stitched brown Ethiopian leather zippered pouches',
    region: 'Addis Ababa',
    description:
      'Set of two zippered travel and stationery pouches crafted from vegetable-tanned Ethiopian leather with hand-whipstitched edges and stamped motifs.',
    materials: [
      'Ethiopian full-grain vegetable-tanned leather',
      'Waxed stitching cord & metal zipper',
    ],
    craftsmanship:
      'Hand-cut, embossed with small floral dies, and saddle-stitched along the borders for long-lasting daily use.',
    origin: 'Addis Ababa, Ethiopia',
    specifications: [
      { label: 'Set Includes', value: '2 zippered leather pouches' },
      { label: 'Finish', value: 'Hand-stitched leather trim' },
    ],
    variationGroups: [
      {
        id: 'leather-tone',
        name: 'Leather Tone',
        required: true,
        options: [
          { id: 'chestnut', label: 'Warm Chestnut', available: true },
          { id: 'espresso', label: 'Deep Espresso', available: true },
        ],
      },
    ],
    stockQuantity: 10,
    isHandmade: true,
    isSample: true,
  },
  {
    id: 'recent-heritage-painting',
    name: 'Highland Heritage Painting',
    artisanId: 'art-gondar-art',
    artisanName: 'Gondar Art Collective (Sample)',
    priceEtb: 5400,
    categoryId: 'paintings-artwork',
    image: require('@/assets/images/crafts/painting.jpg'),
    images: [
      {
        id: 'painting-1',
        source: require('@/assets/images/crafts/painting.jpg'),
        alt: 'Traditional Ethiopian highland narrative painting on canvas',
      },
    ],
    imageAlt: 'Traditional Ethiopian highland narrative painting on canvas',
    region: 'Gondar',
    description:
      'Illustrative highland artwork inspired by classical Ethiopian narrative brushwork, featuring warm ochre, forest green, and cinnabar-terracotta pigments.',
    materials: [
      'Hand-prepared cotton canvas',
      'Mineral and acrylic pigments',
    ],
    craftsmanship:
      'Painted by hand using traditional Ethiopian expressive portraiture proportions and bordered decorative motifs.',
    origin: 'Gondar, Amhara Region, Ethiopia',
    specifications: [
      { label: 'Medium', value: 'Pigment on cotton canvas' },
      { label: 'Presentation', value: 'Unframed rolled canvas' },
    ],
    stockQuantity: 2,
    isHandmade: true,
    isSample: true,
  },
  {
    id: 'recent-clay-decor',
    name: 'Artisan Clay & Woven Decor',
    artisanId: 'art-tigist',
    artisanName: 'Gondar Clay Studio (Sample)',
    priceEtb: 1250,
    categoryId: 'home-decorations',
    image: require('@/assets/images/crafts/gondar-pottery.jpg'),
    images: [
      {
        id: 'decor-1',
        source: require('@/assets/images/crafts/gondar-pottery.jpg'),
        alt: 'Handmade Ethiopian terracotta figurines and small woven grass baskets',
      },
      {
        id: 'decor-2',
        source: require('@/assets/images/crafts/artisan-potter.jpg'),
        alt: 'Ethiopian ceramicist shaping natural clay vessels by hand',
      },
    ],
    imageAlt: 'Handmade Ethiopian terracotta figurines and small woven grass baskets',
    region: 'Gondar',
    description:
      'Decorative shelf centerpiece pairing hand-molded dark terracotta craft pieces with miniature coiled grass vessels from northern Ethiopian ateliers.',
    materials: [
      'Natural fired Ethiopian terracotta clay',
      'Sun-dried highland grass',
    ],
    craftsmanship:
      'Hand-sculpted in small batches and kiln-fired in traditional earth hearths.',
    origin: 'Gondar, Ethiopia',
    specifications: [
      { label: 'Placement', value: 'Indoor tabletop or shelf decor' },
      { label: 'Care', value: 'Dust gently with soft brush' },
    ],
    stockQuantity: 4,
    isHandmade: true,
    isSample: true,
  },
  {
    id: 'recent-tibeb-runner',
    name: 'Shemma Cotton Tibeb Runner',
    artisanId: 'art-tadesse',
    artisanName: 'Shiro Meda Guild (Sample)',
    priceEtb: 2150,
    categoryId: 'handwoven-textiles',
    image: require('@/assets/images/crafts/netela.jpg'),
    images: [
      {
        id: 'runner-1',
        source: require('@/assets/images/crafts/netela.jpg'),
        alt: 'Handwoven white cotton textile featuring geometric Ethiopian Tibeb border',
      },
    ],
    imageAlt: 'Handwoven white cotton textile featuring geometric Ethiopian Tibeb border',
    region: 'Addis Ababa',
    description:
      'Handwoven ivory cotton table runner accented at both ends with geometric Ethiopian Tibeb bands and knotted cotton tassels.',
    materials: [
      '100% hand-spun Ethiopian cotton',
      'Woven Tibeb pattern threads',
    ],
    craftsmanship:
      'Loom-woven in narrow tabletop width with intricate diamond Tibeb motifs.',
    origin: 'Shiro Meda, Addis Ababa, Ethiopia',
    specifications: [
      { label: 'Use', value: 'Dining or coffee-ceremony table runner' },
      { label: 'Availability', value: 'Currently out of stock (sample)' },
    ],
    stockQuantity: 0,
    isHandmade: true,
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

export function getProductById(id: string): ProductItem | undefined {
  return ALL_SAMPLE_PRODUCTS.find((item) => item.id === id);
}

export function getArtisanById(artisanId: string): ArtisanItem | undefined {
  return ALL_SAMPLE_ARTISANS.find((artisan) => artisan.id === artisanId);
}

export function getCategoryLabel(categoryId: CategoryId): string {
  return CATEGORIES.find((cat) => cat.id === categoryId)?.label ?? categoryId;
}

export function getVariationDisplayEntries(
  productId: string,
  selectedVariations: Record<string, string>
): { id: string; label: string; value: string }[] {
  const product = getProductById(productId);
  const groups = product?.variationGroups ?? [];

  return Object.entries(selectedVariations).map(([groupId, value]) => {
    const matchedGroup = groups.find((group) => group.id === groupId);
    return {
      id: groupId,
      label: matchedGroup?.name ?? groupId,
      value,
    };
  });
}
