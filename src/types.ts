// Mirrors the tables in supabase/setup.sql.

export type Role = 'admin' | 'customer';

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  role: Role;
  active: boolean;
  created_at: string;
}

export interface Collection {
  id: string;
  title: string;
  description: string | null;
  /** Path inside the product-images bucket. */
  cover_image: string | null;
  published: boolean;
  published_at: string | null;
  created_at: string;
}

export const UPDATE_CATEGORIES = ['News', 'Restock', 'Event', 'Promotion'] as const;
export type UpdateCategory = (typeof UPDATE_CATEGORIES)[number];

export interface Update {
  id: string;
  title: string;
  summary: string;
  /** Paragraphs separated by a blank line. */
  body: string;
  category: UpdateCategory;
  /** Path inside the product-images bucket. */
  image: string | null;
  author: string;
  published: boolean;
  published_at: string | null;
  created_at: string;
}

export interface ProductImage {
  id: string;
  product_id: string;
  /** Path inside the product-images bucket. */
  storage_path: string;
  sort_order: number;
}

export interface Product {
  id: string;
  collection_id: string;
  name: string;
  description: string | null;
  /** Euros. Supabase returns numeric columns as numbers. */
  price: number | null;
  sizes: string[];
  colors: string[];
  sort_order: number;
  /** When true, only what's in product_stock can be ordered. */
  track_stock: boolean;
  /** Customers may upload their own logo to have printed on it. */
  allow_logo: boolean;
  /** Euros added per piece when a customer adds their own logo. */
  logo_fee: number;
  product_images: ProductImage[];
}

export interface StockRow {
  product_id: string;
  /** '' when the product has no sizes / colours. */
  size: string;
  color: string;
  quantity: number;
}

export const ORDER_STATUSES = ['pending', 'paid', 'failed', 'canceled', 'expired', 'shipped', 'completed'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  size: string | null;
  color: string | null;
  unit_price: number;
  quantity: number;
  /** Path in the private customer-logos bucket. */
  logo_path: string | null;
  logo_placement: string | null;
}

export interface Order {
  id: string;
  order_number: number;
  user_id: string | null;
  email: string;
  status: OrderStatus;
  delivery_method: 'shipping' | 'pickup';
  full_name: string;
  phone: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  country: string | null;
  note: string | null;
  subtotal: number;
  shipping_cost: number;
  total: number;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  payment_method: string | null;
  created_at: string;
  paid_at: string | null;
  fulfilled_at: string | null;
  order_items: OrderItem[];
}

export interface ShopSettings {
  id: number;
  shipping_fee: number;
  /** Null = shipping is never free. */
  free_shipping_from: number | null;
  pickup_enabled: boolean;
  pickup_address: string;
  updated_at: string;
}
