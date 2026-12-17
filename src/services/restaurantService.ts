/**
 * Restaurant service — Supabase operations for restaurant profile & location/geofencing.
 */
import { supabase } from './supabase';
import type { Restaurant } from 'src/types/database';

/**
 * Fetch the active restaurant details (single restaurant instance).
 */
export async function fetchRestaurant(): Promise<Restaurant | null> {
  const { data, error } = await supabase.from('restaurants').select('*').limit(1).maybeSingle();

  if (error) throw new Error(error.message);
  return data as Restaurant | null;
}

/**
 * Update restaurant location & geofencing configuration.
 */
export async function updateRestaurantLocation(
  restaurantId: string,
  config: {
    latitude: number | null;
    longitude: number | null;
    geofence_radius_meters: number;
    is_geofence_enabled: boolean;
  },
): Promise<Restaurant> {
  const { data, error } = await supabase
    .from('restaurants')
    .update({
      latitude: config.latitude,
      longitude: config.longitude,
      geofence_radius_meters: config.geofence_radius_meters,
      is_geofence_enabled: config.is_geofence_enabled,
      updated_at: new Date().toISOString(),
    })
    .eq('id', restaurantId)
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data as Restaurant;
}

/** Festival theme shown to customers. */
export interface CustomerTheme {
  enabled: boolean;
  theme: string;
}

/**
 * Fetch the festival theme setting (callable by anonymous customers via RPC).
 */
export async function fetchCustomerTheme(): Promise<CustomerTheme | null> {
  const { data, error } = await supabase.rpc('get_customer_theme');
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object') return null;
  const row = data as { enabled?: unknown; theme?: unknown };
  return {
    enabled: row.enabled !== false,
    theme: typeof row.theme === 'string' && row.theme ? row.theme : 'christmas',
  };
}

/**
 * Owner: turn the festival theme on/off for customers.
 */
export async function updateFestivalTheme(
  restaurantId: string,
  config: CustomerTheme,
): Promise<Restaurant> {
  const { data, error } = await supabase
    .from('restaurants')
    .update({
      festival_theme_enabled: config.enabled,
      festival_theme: config.theme,
      updated_at: new Date().toISOString(),
    })
    .eq('id', restaurantId)
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data as Restaurant;
}
