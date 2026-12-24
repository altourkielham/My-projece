import { createContext, useContext } from 'react';
import { api, type Query } from '@shared/client';
import type { Category, Partner, Product } from '@shared/types';

export interface Me { partner: Partner; categories: Category[]; products: Product[]; permissions: Record<string, boolean> }
export const MeCtx = createContext<{ me: Me; q: Query<Me> }>(null as never);
export const useMe = () => useContext(MeCtx);
export const useSave = () => { const { q } = useMe(); return async (patch: Partial<Partner>) => { await api('PATCH', '/api/partner/me', patch); await q.refetch(); }; };
