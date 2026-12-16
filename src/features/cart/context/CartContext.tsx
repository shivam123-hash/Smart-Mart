import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ProductItem } from '../../../shared/components/sharedTransition/SharedProductCard';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { useAuth } from '../../auth/context/AuthContext';
import { productDetailApi } from '../../catalog/services/productDetailApi';
import {
  cartApi,
  resolveCartImage,
  type CartLineFlag,
  type CartPricing,
  type CartView,
  type ParkedCartSummary,
} from '../services/cartApi';

export const MAX_QTY_PER_ITEM = 20;

export interface CartItem {
  key: string;
  productId: string;
  name: string;
  size: string;
  price: number;
  originalPrice: number;
  image: string;
  quantity: number;
  /** Only set for guest carts, so the item can be merged into the server cart after login. */
  vendorId?: string;
  availableQty?: number;
  flags?: CartLineFlag[];
}

interface CartContextValue {
  items: CartItem[];
  itemCount: number;
  vendorId: string | null;
  store: CartView['store'];
  serverPricing: CartPricing | null;
  parkedCarts: ParkedCartSummary[];
  hasIssues: boolean;
  isSyncing: boolean;
  /** True until the first cart fetch for a signed-in customer has finished (success or failure). */
  isInitialLoading: boolean;
  addProduct: (product: ProductItem) => void;
  addProducts: (products: ProductItem[]) => void;
  updateQuantity: (id: string, delta: number) => void;
  removeProduct: (id: string) => void;
  clearCart: () => void;
  parkCart: () => Promise<boolean>;
  refreshCart: (vendorId?: string, notifyError?: boolean) => Promise<boolean>;
}

const CartContext = createContext<CartContextValue | null>(null);

const parsePrice = (value: string | undefined): number => {
  const price = Number.parseFloat((value ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(price) && price > 0 ? price : 0;
};

function mapCartViewToItems(view: CartView): CartItem[] {
  return view.items.map((line) => ({
    key: line.productId,
    productId: line.productId,
    name: line.name,
    size: '',
    price: line.currentPrice / 100,
    originalPrice: line.price / 100,
    image: resolveCartImage(line.image),
    quantity: line.qty,
    availableQty: line.availableQty,
    flags: line.flags,
  }));
}

export const CartProvider = ({ children }: React.PropsWithChildren) => {
  const feedback = useFeedback();
  const { isAuthenticated, user } = useAuth();
  const isCustomer = isAuthenticated && user?.role === 'customer';

  // Keep feedback functions behind refs so that callbacks below stay stable even if
  // FeedbackProvider returns new function identities on each render.
  const feedbackRef = useRef(feedback);
  feedbackRef.current = feedback;
  const showToast = useCallback(
    (message: string, kind?: 'success' | 'error' | 'info') =>
      feedbackRef.current.showToast(message, kind),
    [],
  );
  const showDialog = useCallback(
    (title: string, message: string, actionLabel?: string) =>
      feedbackRef.current.showDialog(title, message, actionLabel),
    [],
  );

  const [items, setItems] = useState<CartItem[]>([]);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [store, setStore] = useState<CartView['store']>(null);
  const [serverPricing, setServerPricing] = useState<CartPricing | null>(null);
  const [parkedCarts, setParkedCarts] = useState<ParkedCartSummary[]>([]);
  const [hasIssues, setHasIssues] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  const itemsRef = useRef<CartItem[]>(items);
  itemsRef.current = items;

  // Counter instead of boolean: overlapping requests must not clear the flag early.
  const syncCount = useRef(0);
  const beginSync = useCallback(() => {
    syncCount.current += 1;
    setIsSyncing(true);
  }, []);
  const endSync = useCallback(() => {
    syncCount.current = Math.max(0, syncCount.current - 1);
    if (syncCount.current === 0) {
      setIsSyncing(false);
    }
  }, []);

  // Sequence number for mutations: only the newest response may overwrite state.
  const mutationSeq = useRef(0);

  const applyCartView = useCallback((view: CartView) => {
    setItems(mapCartViewToItems(view));
    setVendorId(view.vendorId);
    setStore(view.store);
    setServerPricing(view.pricing);
    setParkedCarts(view.parkedCarts ?? []);
    setHasIssues(Boolean(view.hasIssues));
  }, []);

  const resetServerState = useCallback(() => {
    setItems([]);
    setVendorId(null);
    setStore(null);
    setServerPricing(null);
    setParkedCarts([]);
    setHasIssues(false);
    setHasLoaded(false);
  }, []);

  const refreshCart = useCallback(
    async (targetVendorId?: string, notifyError = true) => {
      if (!isCustomer) {
        return true;
      }
      const seq = ++mutationSeq.current;
      beginSync();
      try {
        const view = await cartApi.getCart(targetVendorId);
        if (seq === mutationSeq.current) {
          applyCartView(view);
        }
        return true;
      } catch (error) {
        if (notifyError) {
          showToast(getApiErrorMessage(error, 'Could not refresh your cart.'), 'error');
        }
        return false;
      } finally {
        setHasLoaded(true);
        endSync();
      }
    },
    [applyCartView, beginSync, endSync, isCustomer, showToast],
  );

  // Login / logout transitions.
  const wasCustomerRef = useRef(false);
  useEffect(() => {
    const wasCustomer = wasCustomerRef.current;
    wasCustomerRef.current = isCustomer;

    if (!isCustomer) {
      // Keep the guest cart intact; only wipe server-derived state after a logout.
      if (wasCustomer) {
        resetServerState();
      }
      return;
    }

    const guestLines = wasCustomer ? [] : itemsRef.current.filter((item) => item.vendorId);
    (async () => {
      if (guestLines.length > 0) {
        beginSync();
        let failed = 0;
        for (const line of guestLines) {
          try {
            const result = await cartApi.addItem({
              vendorId: line.vendorId as string,
              productId: line.productId,
              qty: line.quantity,
            });
            applyCartView(result.cart);
          } catch {
            failed += 1;
          }
        }
        endSync();
        if (failed > 0) {
          showToast(
            `${failed} item${failed > 1 ? 's' : ''} from your guest cart could not be added.`,
            'info',
          );
        }
      }
      await refreshCart();
    })();
  }, [applyCartView, beginSync, endSync, isCustomer, refreshCart, resetServerState, showToast]);

  const addProducts = useCallback(
    (products: ProductItem[]) => {
      const validProducts = products
        .map((product) => ({
          ...product,
          parsedPrice: parsePrice(product.price),
          parsedOriginalPrice: parsePrice(product.originalPrice),
        }))
        .filter((product) => product.parsedPrice > 0 && product.id && product.name && product.image);

      if (validProducts.length !== products.length) {
        showDialog(
          'Unable to add items',
          'One or more products are missing a valid name, price, or image.',
        );
        return;
      }
      if (validProducts.length === 0) {
        return;
      }

      if (!isCustomer) {
        setItems((current) => {
          const next = [...current];
          validProducts.forEach((product) => {
            const key = `${product.id}:${product.name}`;
            const existingIndex = next.findIndex((item) => item.key === key);
            if (existingIndex !== -1) {
              next[existingIndex] = {
                ...next[existingIndex],
                quantity: Math.min(MAX_QTY_PER_ITEM, next[existingIndex].quantity + 1),
              };
            } else {
              next.push({
                key,
                productId: product.id,
                name: product.name,
                size: product.size ?? '',
                price: product.parsedPrice,
                originalPrice: product.parsedOriginalPrice,
                image: product.image,
                quantity: 1,
                vendorId: (product as ProductItem).store?.id,
              });
            }
          });
          return next;
        });
        showToast(
          validProducts.length === 1 ? 'Added to cart.' : 'Items added to cart.',
          'success',
        );
        return;
      }

      // Synced backend cart flow — apply optimistic update immediately so UI responds in 0ms
      const snapshot = itemsRef.current;
      setItems((current) => {
        const next = [...current];
        validProducts.forEach((product) => {
          const existingIndex = next.findIndex((item) => item.productId === product.id);
          if (existingIndex !== -1) {
            next[existingIndex] = {
              ...next[existingIndex],
              quantity: Math.min(MAX_QTY_PER_ITEM, next[existingIndex].quantity + 1),
            };
          } else {
            next.push({
              key: product.id,
              productId: product.id,
              name: product.name,
              size: product.size ?? '',
              price: product.parsedPrice,
              originalPrice: product.parsedOriginalPrice,
              image: product.image,
              quantity: 1,
              vendorId: (product as ProductItem).store?.id,
            });
          }
        });
        return next;
      });

      (async () => {
        beginSync();
        const seq = ++mutationSeq.current;
        const added: string[] = [];
        const failed: string[] = [];
        let lastParked: ParkedCartSummary | null = null;
        let lastError: unknown = null;
        let lastCart: CartView | null = null;

        for (const product of validProducts) {
          let resolvedVendorId: string | undefined = (product as ProductItem).store?.id;
          if (!resolvedVendorId) {
            try {
              const detail = await productDetailApi.getProductById(product.id);
              resolvedVendorId = detail.store?.id;
            } catch (error) {
              lastError = error;
              failed.push(product.name);
              continue;
            }
          }

          if (!resolvedVendorId) {
            failed.push(product.name);
            continue;
          }

          try {
            const result = await cartApi.addItem({
              vendorId: resolvedVendorId,
              productId: product.id,
              qty: 1,
            });
            lastCart = result.cart;
            added.push(product.name);
            if (result.parked) {
              lastParked = result.parked;
            }
          } catch (error) {
            lastError = error;
            failed.push(product.name);
          }
        }

        if (lastCart && seq === mutationSeq.current) {
          applyCartView(lastCart);
        }
        endSync();

        if (failed.length > 0) {
          if (added.length === 0 && seq === mutationSeq.current) {
            setItems(snapshot);
          }
          const detail = lastError ? ` ${getApiErrorMessage(lastError)}` : '';
          if (added.length > 0) {
            showToast(
              `Added ${added.length} item${added.length > 1 ? 's' : ''}, but could not add: ${failed.join(', ')}.${detail}`,
              'error',
            );
          } else {
            showToast(
              getApiErrorMessage(lastError, `Unable to add ${failed.join(', ')} to your cart.`),
              'error',
            );
          }
          return;
        }

        if (lastParked) {
          showToast(
            `Added to cart. Previous basket from ${lastParked.storeName} was saved.`,
            'info',
          );
        } else {
          showToast(
            validProducts.length === 1 ? '1 item added to cart.' : 'Items added to cart.',
            'success',
          );
        }
      })();
    },
    [applyCartView, beginSync, endSync, isCustomer, showDialog, showToast],
  );

  const addProduct = useCallback(
    (product: ProductItem) => {
      addProducts([product]);
    },
    [addProducts],
  );

  const qtyTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const qtySnapshotsRef = useRef<Record<string, CartItem[]>>({});

  const updateQuantity = useCallback(
    (id: string, delta: number) => {
      const snapshot = itemsRef.current;
      const target = snapshot.find((item) => item.key === id || item.productId === id);
      if (!target) {
        return;
      }

      const requested = target.quantity + delta;
      if (delta > 0) {
        const stockCap =
          typeof target.availableQty === 'number' ? target.availableQty : MAX_QTY_PER_ITEM;
        if (requested > stockCap) {
          showToast(
            stockCap <= 0 ? 'This item is out of stock.' : `Only ${stockCap} available in stock.`,
            'info',
          );
          return;
        }
        if (requested > MAX_QTY_PER_ITEM) {
          showToast(`Maximum ${MAX_QTY_PER_ITEM} units per item.`, 'info');
          return;
        }
      }
      const nextQty = Math.max(0, requested);

      if (!qtySnapshotsRef.current[target.productId]) {
        qtySnapshotsRef.current[target.productId] = snapshot;
      }

      // Instant optimistic local update
      setItems((current) =>
        current
          .map((item) => (item.key === target.key ? { ...item, quantity: nextQty } : item))
          .filter((item) => item.quantity > 0),
      );

      if (!isCustomer) {
        return;
      }

      if (qtyTimersRef.current[target.productId]) {
        clearTimeout(qtyTimersRef.current[target.productId]);
      }

      const seq = ++mutationSeq.current;
      qtyTimersRef.current[target.productId] = setTimeout(async () => {
        const rollbackSnapshot = qtySnapshotsRef.current[target.productId] ?? snapshot;
        delete qtySnapshotsRef.current[target.productId];
        delete qtyTimersRef.current[target.productId];
        try {
          const updated =
            nextQty === 0
              ? await cartApi.removeItem(target.productId)
              : await cartApi.updateItem(target.productId, nextQty);
          if (seq === mutationSeq.current) {
            setVendorId(updated.vendorId);
            setStore(updated.store);
            setServerPricing(updated.pricing);
          }
        } catch (error) {
          if (seq !== mutationSeq.current) {
            return;
          }
          const refreshed = await refreshCart(undefined, false);
          if (!refreshed) {
            setItems(rollbackSnapshot);
          }
          showToast(getApiErrorMessage(error, 'Unable to update item quantity.'), 'error');
        }
      }, 220);
    },
    [isCustomer, refreshCart, showToast],
  );

  const removeProduct = useCallback(
    (id: string) => {
      const target = itemsRef.current.find((item) => item.key === id || item.productId === id);
      if (!isCustomer || !target) {
        setItems((current) =>
          current.filter((item) => item.key !== id && item.productId !== id),
        );
        return;
      }

      const seq = ++mutationSeq.current;
      (async () => {
        try {
          const updated = await cartApi.removeItem(target.productId);
          if (seq === mutationSeq.current) {
            applyCartView(updated);
          }
        } catch (error) {
          showToast(
            getApiErrorMessage(error, 'Unable to remove this item from your cart.'),
            'error',
          );
        }
      })();
    },
    [applyCartView, isCustomer, showToast],
  );

  const clearCart = useCallback(() => {
    if (!isCustomer) {
      setItems([]);
      setServerPricing(null);
      setHasIssues(false);
      return;
    }

    const seq = ++mutationSeq.current;
    (async () => {
      try {
        const updated = await cartApi.clearCart();
        if (seq === mutationSeq.current) {
          applyCartView(updated);
        }
      } catch (error) {
        showToast(getApiErrorMessage(error, 'Unable to clear your cart.'), 'error');
      }
    })();
  }, [applyCartView, isCustomer, showToast]);

  const parkCart = useCallback(async () => {
    if (!isCustomer) {
      return false;
    }
    const seq = ++mutationSeq.current;
    try {
      const result = await cartApi.parkCart(vendorId ?? undefined);
      if (seq === mutationSeq.current) {
        applyCartView(result.cart);
      }
      showToast('Basket saved for later.', 'success');
      return true;
    } catch (error) {
      showToast(getApiErrorMessage(error, 'Unable to save basket for later.'), 'error');
      return false;
    }
  }, [applyCartView, isCustomer, showToast, vendorId]);

  const itemCount = useMemo(
    () => items.reduce((total, item) => total + item.quantity, 0),
    [items],
  );

  const isInitialLoading = isCustomer && !hasLoaded;

  const value = useMemo(
    () => ({
      items,
      itemCount,
      vendorId,
      store,
      serverPricing,
      parkedCarts,
      hasIssues,
      isSyncing,
      isInitialLoading,
      addProduct,
      addProducts,
      updateQuantity,
      removeProduct,
      clearCart,
      parkCart,
      refreshCart,
    }),
    [
      items,
      itemCount,
      vendorId,
      store,
      serverPricing,
      parkedCarts,
      hasIssues,
      isSyncing,
      isInitialLoading,
      addProduct,
      addProducts,
      updateQuantity,
      removeProduct,
      clearCart,
      parkCart,
      refreshCart,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export const useCart = (): CartContextValue => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within CartProvider.');
  }
  return context;
};