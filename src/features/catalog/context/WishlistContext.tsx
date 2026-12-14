import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { useAuth } from '../../auth/context/AuthContext';
import {
  mapWishlistRowToCard,
  wishlistApi,
  type WishlistCardItem,
} from '../services/wishlistApi';

interface WishlistContextValue {
  items: WishlistCardItem[];
  isLoading: boolean;
  loadError: string | null;
  isFavorite: (productId?: string | null) => boolean;
  toggleFavorite: (item: Partial<WishlistCardItem> & { id: string }) => Promise<boolean>;
  refreshWishlist: () => Promise<void>;
}

const WishlistContext = createContext<WishlistContextValue | null>(null);

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useFeedback();
  const [items, setItems] = useState<WishlistCardItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshWishlist = useCallback(async () => {
    if (!isAuthenticated || user?.role !== 'customer') {
      setItems([]);
      setLoadError(null);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const rows = await wishlistApi.getWishlist();
      setItems(rows.map(mapWishlistRowToCard));
    } catch (error) {
      setLoadError(getApiErrorMessage(error, 'Could not load your favourites.'));
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, user?.role]);

  useEffect(() => {
    refreshWishlist();
  }, [refreshWishlist]);

  const favoriteIds = useMemo(() => new Set(items.map((item) => item.id)), [items]);

  const isFavorite = useCallback(
    (productId?: string | null) => {
      if (!productId) {
        return false;
      }
      return favoriteIds.has(productId);
    },
    [favoriteIds],
  );

  const toggleFavorite = useCallback(
    async (item: Partial<WishlistCardItem> & { id: string }): Promise<boolean> => {
      const currentlySaved = favoriteIds.has(item.id);
      const nextSaved = !currentlySaved;

      const normalizedItem: WishlistCardItem = {
        id: item.id,
        name: item.name || 'Product',
        size: item.size || '',
        price: item.price || '₹0',
        originalPrice: item.originalPrice || item.price || '₹0',
        image: item.image || 'https://cdn-icons-png.flaticon.com/512/3194/3194591.png',
        images: item.images,
      };

      setItems((prev) =>
        nextSaved ? [normalizedItem, ...prev.filter((p) => p.id !== item.id)] : prev.filter((p) => p.id !== item.id),
      );

      if (!isAuthenticated || user?.role !== 'customer') {
        showToast(nextSaved ? 'Added to favourites' : 'Removed from favourites', 'info');
        return nextSaved;
      }

      try {
        if (nextSaved) {
          await wishlistApi.addFavorite(item.id);
          showToast('Saved to favourites', 'success');
        } else {
          await wishlistApi.removeFavorite(item.id);
          showToast('Removed from favourites', 'info');
        }
        return nextSaved;
      } catch (error) {
        // Revert optimistic update
        setItems((prev) =>
          currentlySaved
            ? [normalizedItem, ...prev.filter((p) => p.id !== item.id)]
            : prev.filter((p) => p.id !== item.id),
        );
        const message = getApiErrorMessage(error, 'Unable to update favourites right now.');
        showToast(message, 'error');
        return currentlySaved;
      }
    },
    [favoriteIds, isAuthenticated, user?.role, showToast],
  );

  const value = useMemo<WishlistContextValue>(
    () => ({
      items,
      isLoading,
      loadError,
      isFavorite,
      toggleFavorite,
      refreshWishlist,
    }),
    [items, isLoading, loadError, isFavorite, toggleFavorite, refreshWishlist],
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist(): WishlistContextValue {
  const ctx = useContext(WishlistContext);
  if (!ctx) {
    throw new Error('useWishlist must be used inside <WishlistProvider>');
  }
  return ctx;
}
