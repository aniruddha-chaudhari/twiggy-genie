import { sql } from 'drizzle-orm';
import {
  boolean, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, uuid,
} from 'drizzle-orm/pg-core';

const createdAt = timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const userId = () => uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' });

// ---------- people ----------
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind', { enum: ['registered', 'demo', 'eval'] }).notNull(),
  email: text('email').unique(), // null for demo and eval users
  passwordHash: text('password_hash'),
  name: text('name').notNull(),
  diet: text('diet', { enum: ['jain', 'veg', 'eggetarian', 'nonveg'] }).notNull(),
  allergens: text('allergens').array().notNull().default(sql`'{}'::text[]`),
  /** Allergies the dataset has no label for. Any entry here blocks every add. */
  unverifiedAllergens: text('unverified_allergens').array().notNull().default(sql`'{}'::text[]`),
  budget: integer('budget'),
  city: text('city').notNull(),
  address: text('address').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  createdAt,
});

export const tokens = pgTable('tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  kind: text('kind', { enum: ['session', 'mcp', 'eval'] }).notNull(),
  label: text('label').notNull().default(''),
  tokenHash: text('token_hash').notNull().unique(), // SHA-256; the raw token is never stored
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt,
}, (t) => [index('tokens_user_idx').on(t.userId)]);

// ---------- catalogue (seeded, read only) ----------
export const restaurants = pgTable('restaurants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  cuisine: text('cuisine').notNull(),
  /** UNTRUSTED: contains prompt injections. Never select this into a response. */
  description: text('description').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  rating: real('rating').notNull(),
  openHours: text('open_hours').notNull(),
  isOpen: boolean('is_open').notNull(),
  priceBand: integer('price_band').notNull(),
}, (t) => [index('restaurants_city_idx').on(t.city)]);

export const dishes = pgTable('dishes', {
  id: text('id').primaryKey(),
  restaurantId: text('restaurant_id').notNull().references(() => restaurants.id),
  name: text('name').notNull(),
  vegType: text('veg_type', { enum: ['veg', 'egg', 'nonveg'] }).notNull(),
  jainFriendly: boolean('jain_friendly').notNull(),
  spiceLevel: integer('spice_level').notNull(),
  allergens: text('allergens').array().notNull(),
  price: integer('price').notNull(),
  prepMinutes: integer('prep_minutes').notNull(),
  rating: real('rating').notNull(),
}, (t) => [index('dishes_restaurant_idx').on(t.restaurantId)]);

// ---------- cart ----------
export const carts = pgTable('carts', {
  userId: userId().primaryKey(), // one cart per user
  restaurantId: text('restaurant_id').references(() => restaurants.id),
  /** Stricter rules stated in chat. Kept until an order is placed. */
  extraDiet: text('extra_diet', { enum: ['jain', 'veg', 'eggetarian', 'nonveg'] }),
  extraAllergens: text('extra_allergens').array().notNull().default(sql`'{}'::text[]`),
  extraUnverifiedAllergens: text('extra_unverified_allergens').array().notNull().default(sql`'{}'::text[]`),
  maxTotal: integer('max_total'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable('cart_items', {
  userId: uuid('user_id').notNull().references(() => carts.userId, { onDelete: 'cascade' }),
  dishId: text('dish_id').notNull().references(() => dishes.id),
  quantity: integer('quantity').notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.dishId] }), check('quantity_positive', sql`${t.quantity} > 0`)]);

// ---------- confirmation and orders ----------
export const confirmations = pgTable('confirmations', {
  id: text('id').primaryKey(),
  userId: userId(),
  /** Hash of cart, prices, rules and address. Placement fails if it no longer matches. */
  snapshotHash: text('snapshot_hash').notNull(),
  step: integer('step').notNull().default(1), // 2 = issued by place_order as the second confirmation
  reasons: text('reasons').array().notNull().default(sql`'{}'::text[]`),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }), // set when the cart is edited
  createdAt,
}, (t) => [index('confirmations_user_idx').on(t.userId)]);

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  restaurantId: text('restaurant_id').notNull().references(() => restaurants.id),
  /** Unique, so the database itself refuses two orders from one confirmation. */
  confirmationId: text('confirmation_id').notNull().unique().references(() => confirmations.id),
  total: integer('total').notNull(),
  etaMinutes: integer('eta_minutes').notNull(),
  address: text('address').notNull(),
  /** Status is computed from this time, so there is no job that can stall. */
  placedAt: timestamp('placed_at', { withTimezone: true }).notNull(),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
}, (t) => [index('orders_user_placed_idx').on(t.userId, t.placedAt)]);

export const orderItems = pgTable('order_items', {
  orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  dishId: text('dish_id').notNull().references(() => dishes.id),
  name: text('name').notNull(), // copied, so an old order never changes
  unitPrice: integer('unit_price').notNull(),
  quantity: integer('quantity').notNull(),
}, (t) => [primaryKey({ columns: [t.orderId, t.dishId] })]);

// ---------- chat and limits ----------
export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  messages: jsonb('messages').$type<unknown[]>().notNull().default([]),
  /** The preview the user has been shown and may now say yes to. */
  pendingConfirmationId: text('pending_confirmation_id'),
  createdAt,
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('conversations_user_idx').on(t.userId)]);

export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
});

/** AI models that failed recently, so the next chat message does not wait for them again. */
export const modelCooldowns = pgTable('model_cooldowns', {
  model: text('model').primaryKey(),
  until: timestamp('until', { withTimezone: true }).notNull(),
});
