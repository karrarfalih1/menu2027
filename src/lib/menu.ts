export type MenuItem = {
  id: string;
  name: string;
  description?: string;
  price: number;
  image?: string;
  available?: boolean;
};

export type MenuCategory = {
  id: string;
  name: string;
  items: MenuItem[];
};

export type Restaurant = {
  slug: string;
  name: string;
  tagline?: string;
  currency: string;
  phone?: string;
  /** منطقة IANA الزمنية؛ عليها يُبنى اليوم التشغيلي وترقيم الطلبات. */
  timeZone: string;
  categories: MenuCategory[];
};

const restaurants: Restaurant[] = [
  {
    slug: "demo",
    name: "مطعم تجريبي",
    tagline: "مأكولات شرقية وغربية",
    currency: "د.ع",
    phone: "07700000000",
    timeZone: "Asia/Baghdad",
    categories: [
      {
        id: "starters",
        name: "المقبلات",
        items: [
          { id: "hummus", name: "حمص", description: "بزيت الزيتون والصنوبر", price: 4000 },
          { id: "fattoush", name: "فتوش", price: 5000 },
        ],
      },
      {
        id: "mains",
        name: "الأطباق الرئيسية",
        items: [
          { id: "kebab", name: "كباب لحم", description: "مع رز وخضار مشوية", price: 12000 },
          { id: "tikka", name: "تكة دجاج", price: 10000 },
          { id: "burger", name: "برغر", price: 8000, available: false },
        ],
      },
      {
        id: "drinks",
        name: "المشروبات",
        items: [
          { id: "lemon", name: "ليمون بالنعناع", price: 3000 },
          { id: "tea", name: "شاي", price: 1000 },
        ],
      },
    ],
  },
];

/** مصدر البيانات مؤقتاً؛ يُستبدل بطلب للباك اند حين يجهز. */
export async function getRestaurant(slug: string): Promise<Restaurant | null> {
  return restaurants.find((r) => r.slug === slug) ?? null;
}

export async function getRestaurantSlugs(): Promise<string[]> {
  return restaurants.map((r) => r.slug);
}

export function formatPrice(price: number, currency: string): string {
  return `${price.toLocaleString("ar-IQ")} ${currency}`;
}
