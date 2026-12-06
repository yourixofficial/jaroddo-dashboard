// Mirrors the tables in supabase/setup.sql.

export type Role = 'admin' | 'customer';

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  role: Role;
  /** False when blocked, and while a new sign-up waits for approval. */
  active: boolean;
  /** False while an account the customer created in the app waits for an admin. */
  approved: boolean;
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
  /** Collection the update links to in the app, or null. */
  collection_id: string | null;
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
  /** Only on orders from before free placement. */
  logo_placement: string | null;
  logo_layout: LogoLayout | null;
}

/** Where the customer put their logo, relative to the product photo (same as in the app). */
export interface LogoLayout {
  /** Path of the product photo in product-images, or null for a product without photos. */
  image: string | null;
  /** Centre of the logo, 0–1 from the left / top edge of the photo. */
  x: number;
  y: number;
  /** Logo width as a fraction of the photo width. */
  width: number;
  /** Clockwise, in degrees. */
  rotation: number;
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
  /** First-order discount in euros (total = subtotal - discount + shipping_cost). */
  discount: number;
  shipping_cost: number;
  total: number;
  payment_provider: 'stripe' | 'mollie';
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  mollie_payment_id: string | null;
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
  /** % off the products of a customer's first paid order; 0 = off. */
  first_order_discount: number;
  updated_at: string;
}

/** Getsuyoubi branding (dashboard → Settings). Readable by everyone, also before signing in. */
export interface AppSettings {
  id: number;
  company_name: string;
  /** Paths in the product-images bucket (folder branding/). */
  logo_path: string | null;
  logo_dark_path: string | null;
  icon_path: string | null;
  /** '#rrggbb', or null for the built-in colours. */
  primary_color: string | null;
  accent_color: string | null;
  /** Pixels. */
  intro_logo_width: number;
  login_logo_width: number;
  header_logo_height: number;
  updated_at: string;
}

/** What payment_settings_status() returns: secrets are masked ("sk_live_…1234"). */
export interface PaymentSettingsStatus {
  provider: 'stripe' | 'mollie';
  stripe_publishable_key: string | null;
  stripe_secret_key: string | null;
  stripe_webhook_secret: string | null;
  mollie_api_key: string | null;
  updated_at: string | null;
}
