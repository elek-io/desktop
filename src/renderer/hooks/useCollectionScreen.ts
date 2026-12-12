import { createContext, useContext } from 'react';

// What a Collection's screen shares with the list of Entries beside whatever of
// it is open. It is a hook module of its own rather than part of the screen, so
// the list and the Entry's editor import no route.

export interface CollectionScreenContextValue {
  /**
   * Says that an Entry was deleted, so the list of Entries takes the focus back
   * to the row that stands where the deleted one stood.
   */
  onEntryDeleted: (id: string) => void;
}

export const CollectionScreenContext =
  createContext<CollectionScreenContextValue | null>(null);

/** What a Collection's screen shares with the list of its Entries. */
export function useCollectionScreen(): CollectionScreenContextValue {
  const context = useContext(CollectionScreenContext);

  if (context === null) {
    throw new Error(
      'useCollectionScreen must be used within a Collection screen, which provides it'
    );
  }

  return context;
}
