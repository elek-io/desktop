import { createContext, useContext } from 'react';

// What the Assets screen shares with the pane beside its grid. It is a hook
// module of its own rather than part of the screen, so the pane imports no
// route.

export interface AssetsScreenContextValue {
  /**
   * The files Add Asset picked, which the pane that adds Assets is about, one
   * row each. Empty while nothing was picked in this window yet.
   */
  pickedFilePaths: string[];
  /**
   * Says that an Asset was deleted, so the grid takes the focus back to the
   * card that stands where the deleted one stood.
   */
  onAssetDeleted: (id: string) => void;
}

export const AssetsScreenContext =
  createContext<AssetsScreenContextValue | null>(null);

/** What the Assets screen shares with its pane. */
export function useAssetsScreen(): AssetsScreenContextValue {
  const context = useContext(AssetsScreenContext);

  if (context === null) {
    throw new Error(
      'useAssetsScreen must be used within the Assets screen, which provides it'
    );
  }

  return context;
}
