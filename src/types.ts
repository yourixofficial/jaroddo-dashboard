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
  product_images: ProductImage[];
}
