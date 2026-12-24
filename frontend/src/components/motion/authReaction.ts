import { createContext } from 'react';

// No credentials or field values enter the animation layer.
export const LoginRejected = createContext<() => void>(() => {});
