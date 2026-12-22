'use client';

import { ApiError, api } from './api';
import { useQuery } from './hooks';
import type { LocationRef } from './types';

/** Names already known in this tab, so a place is looked up at most once. */
const known = new Map<string, LocationRef>();

const ID = /^[A-Za-z0-9_-]{1,40}$/;

export interface ResolvedLocation {
  /** The place, once its name is known. */
  location: { id: string; name: string; district?: string } | null;
  loading: boolean;
  /** The id does not belong to a place we serve (any more). */
  missing: boolean;
}

/**
 * Resolves a location id from a URL to its name with `GET /locations/:id`. A shared or
 * bookmarked link carries only ids; this is what turns them back into "Kathmandu".
 */
export function useLocation(id: string | null | undefined): ResolvedLocation {
  const valid = typeof id === 'string' && ID.test(id);
  const cached = valid ? known.get(id) : undefined;
  const query = useQuery(valid && !cached ? `location:${id}` : null, async (signal) => {
    const found = await api<LocationRef>(`/locations/${id}`, { signal });
    known.set(found.id, found);
    return found;
  });
  const found = cached ?? (query.data && query.data.id === id ? query.data : undefined);
  return {
    location: found ? { id: found.id, name: found.name, district: found.district } : null,
    loading: valid && !found && query.loading,
    missing: Boolean(id) && (!valid || (query.error instanceof ApiError && query.error.status === 404)),
  };
}
