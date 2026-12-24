/**
 * The shared contract. REST, MCP, the agent and the web app all use these shapes.
 * Add to this file if you must, but never change the meaning of what is here.
 */
import { z } from 'zod';

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
export const DIETS = ['jain', 'veg', 'eggetarian', 'nonveg'] as const; // strictest first
export const ALLERGENS = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish', 'fish'] as const;
export const ORDER_STATUSES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'] as const;

/** Above this many rupees, an order needs a second confirmation. Exactly this amount does not. */
export const SECOND_CONFIRMATION_ABOVE = 2000;
export const CONFIRMATION_TTL_MS = 10 * 60_000;
export const TRAVEL_SPEED_KMH = 25;
/** Seconds after placement at which each status begins. */
export const STATUS_AT_SECONDS = { PLACED: 0, ACCEPTED: 15, PREPARING: 40, OUT_FOR_DELIVERY: 75, DELIVERED: 120 } as const;

export const Diet = z.enum(DIETS);
export const City = z.enum(CITIES);
export const OrderStatus = z.enum(ORDER_STATUSES);
const rupees = z.number().int().nonnegative();

// ---------- shared shapes ----------
export const Dish = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number().int(), // 0 to 5 in the data
  allergens: z.array(z.string()),
  price: rupees,
  prep_minutes: z.number().int(),
  rating: z.number(),
});

/** Deliberately has no `description`: that field contains prompt injections. */
export const Restaurant = z.object({
  id: z.string(),
  name: z.string(),
  city: City,
  cuisine: z.string(),
  rating: z.number(),
  price_band: z.number().int(),
  is_open: z.boolean(),
  open_hours: z.string(),
  distance_km: z.number(),
});

export const Cart = z.object({
  restaurant: Restaurant.nullable(),
  items: z.array(z.object({ dish: Dish, quantity: z.number().int().positive(), line_total: rupees })),
  total: rupees,
  eta_minutes: z.number().int().nullable(),
  /** Rules in force: the profile plus anything stricter said in chat. */
  rules: z.object({
    diet: Diet,
    allergens: z.array(z.string()),
    unverified_allergens: z.array(z.string()),
    max_total: rupees.nullable(),
    budget: rupees.nullable(),
  }),
});

export const SecondConfirmationReason = z.enum(['ABOVE_2000', 'OVER_BUDGET']);

export const Order = z.object({
  id: z.string(),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), unit_price: rupees, quantity: z.number().int() })),
  total: rupees,
  address: z.string(),
  eta_minutes: z.number().int(),
  status: OrderStatus,
  placed_at: z.string(),
  /** Statuses reached so far, oldest first. */
  timeline: z.array(z.object({ status: OrderStatus, at: z.string() })),
  can_cancel: z.boolean(),
});

// ---------- tool inputs and outputs ----------
const tighten = {
  diet: Diet.optional().describe('Stricter diet stated in chat. It can only tighten the profile diet.'),
  exclude_allergens: z.array(z.string()).max(20).optional().describe('Extra allergens stated in chat.'),
};

export const SearchInput = z.object({
  query: z.string().max(100).optional().describe('Dish, cuisine or restaurant name, for example "chicken biryani". Leave it out to browse. Put taste, price, time, diet and allergies in the other fields.'),
  cuisine: z.string().max(50).optional(),
  veg_only: z.boolean().optional(),
  max_price: rupees.optional().describe('Highest price for one dish, in rupees.'),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  limit: z.number().int().min(1).max(20).default(5),
  ...tighten,
});
export const SearchOutput = z.object({
  restaurants: z.array(Restaurant.extend({
    eta_minutes: z.number().int().describe('Fastest matching dish.'),
    dishes: z.array(Dish.extend({ eta_minutes: z.number().int() })),
  })),
  hidden: z.object({ count: z.number().int(), reasons: z.array(z.string()) })
    .describe('Matching dishes left out because they break the diet or allergy rules.'),
  alternatives: z.array(Dish.extend({ restaurant_name: z.string(), eta_minutes: z.number().int() })).optional()
    .describe('Only when nothing matched: up to 3 safe dishes that meet the other filters. Offer them by name.'),
});

export const MenuInput = z.object({ restaurant_id: z.string(), query: z.string().max(100).optional() });
export const MenuOutput = z.object({
  restaurant: Restaurant,
  dishes: z.array(Dish.extend({ allowed: z.boolean(), blocked_reasons: z.array(z.string()) })),
});

export const AddToCartInput = z.object({
  dish_id: z.string(),
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(['add', 'set']).default('add').describe('"set" replaces the quantity; "set" with 0 removes the dish.'),
  replace_cart: z.boolean().default(false).describe('Empty the cart first. Only after the user agrees.'),
  max_total: rupees.optional().describe('Strict price limit for the whole cart. Send it only when the user states an amount, and never raise it to make a dish fit.'),
  ...tighten,
});
export const CartOutput = z.object({ cart: Cart });

export const PreviewOutput = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  cart: Cart,
  address: z.string(),
  eta_minutes: z.number().int(),
  requires_second_confirmation: z.boolean(),
  reasons: z.array(SecondConfirmationReason),
});

export const PlaceInput = z.object({ confirmation_id: z.string() });
/** One flat object, because MCP output schemas must be objects rather than unions. */
export const PlaceOutput = z.object({
  status: z.enum(['placed', 'needs_second_confirmation']),
  order: Order.optional(),
  confirmation_id: z.string().optional(),
  reasons: z.array(SecondConfirmationReason).optional(),
});

export const TrackInput = z.object({ order_id: z.string().optional().describe('Defaults to the latest order.') });
export const CancelInput = z.object({ order_id: z.string().optional().describe('Defaults to the latest order.') });
export const OrderOutput = z.object({ order: Order });

// ---------- profile ----------
export const Profile = z.object({
  id: z.string(),
  email: z.string().nullable(),
  name: z.string(),
  kind: z.enum(['registered', 'demo', 'eval']),
  diet: Diet,
  allergens: z.array(z.string()),
  unverified_allergens: z.array(z.string()),
  budget: rupees.nullable(),
  city: City,
  address: z.string(),
  lat: z.number(),
  lng: z.number(),
});

export type Dish = z.infer<typeof Dish>;
export type Restaurant = z.infer<typeof Restaurant>;
export type Cart = z.infer<typeof Cart>;
export type Order = z.infer<typeof Order>;
export type Profile = z.infer<typeof Profile>;
export type Diet = z.infer<typeof Diet>;
export type City = z.infer<typeof City>;

/** Business operations. The user always comes from the token, never from tool input. */
export interface CommerceService {
  searchRestaurants(userId: string, input: z.input<typeof SearchInput>): Promise<z.infer<typeof SearchOutput>>;
  getMenu(userId: string, input: z.input<typeof MenuInput>): Promise<z.infer<typeof MenuOutput>>;
  addToCart(userId: string, input: z.input<typeof AddToCartInput>): Promise<z.infer<typeof CartOutput>>;
  viewCart(userId: string): Promise<z.infer<typeof CartOutput>>;
  previewOrder(userId: string): Promise<z.infer<typeof PreviewOutput>>;
  placeOrder(userId: string, input: z.input<typeof PlaceInput>): Promise<z.infer<typeof PlaceOutput>>;
  trackOrder(userId: string, input: z.input<typeof TrackInput>): Promise<z.infer<typeof OrderOutput>>;
  cancelOrder(userId: string, input: z.input<typeof CancelInput>): Promise<z.infer<typeof OrderOutput>>;
  listOrders(userId: string, limit?: number): Promise<Order[]>;
}
