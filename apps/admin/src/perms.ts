import { useUser } from '@shared/client';
/** Hides what this admin may not use. The server enforces the same rules on every request. */
export function useCan() { const u = useUser(); return (...keys: string[]) => !!u && (u.isSuper || keys.some((k) => u.permissions[k])); }
