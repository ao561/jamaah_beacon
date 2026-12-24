import { useSyncExternalStore } from 'react';
import { getSaved, onSavedChange } from '../lib/places';

export const usePlaces = () => useSyncExternalStore(onSavedChange, getSaved);
