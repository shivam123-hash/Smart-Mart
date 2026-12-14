import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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

export interface CartItem {
  key: string;
  productId: string;
  name: string;
  size: string;
  price: number;
  originalPrice: number;
  image: string;
  quantity: number;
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
  addProduct: (product: ProductItem) => void;
  addProducts: (products: ProductItem[]) => void;
  updateQuantity: (id: string, delta: number) => void;
  removeProduct: (id: string) => void;
  clearCart: () => void;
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
  const { showDialog, showToast } = useFeedback();
  const { isAuthenticated, user } = useAuth();
  const isCustomer = isAuthenticated && user?.role === 'customer';

  const [items, setItems] = useState<CartItem[]>([]);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [store, setStore] = useState<CartView['store']>(null);
  const [serverPricing, setServerPricing] = useState<CartPricing | null>(null);
  const [parkedCarts, setParkedCarts] = useState<ParkedCartSummary[]>([]);
  const [hasIssues, setHasIssues] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const applyCartView = useCallback((view: CartView) => {
    setItems(mapCartViewToItems(view));
    setVendorId(view.vendorId);
    setStore(view.store);
    setServerPricing(view.pricing);
    setParkedCarts(view.parkedCarts ?? []);
    setHasIssues(Boolean(view.hasIssues));
  }, []);

  const refreshCart = useCallback(
    async (targetVendorId?: string, notifyError = true) => {
      if (!isCustomer) {
        return true;
      }
      setIsSyncing(true);
      try {
        const view = await cartApi.getCart(targetVendorId);
        applyCartView(view);
        return true;
      } catch (error) {
        if (notifyError) {
          showToast(getApiErrorMessage(error, 'Could not refresh your cart.'), 'error');
        }
        return false;
      } finally {
        setIsSyncing(false);
      }
    },
    [applyCartView, isCustomer, showToast],
  );

  useEffect(() => {
    if (isCustomer) {
      refreshCart();
    } else {
      setItems([]);
      setVendorId(null);
      setStore(null);
      setServerPricing(null);
      setParkedCarts([]);
      setHasIssues(false);
    }
  }, [isCustomer, refreshCart]);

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
                quantity: next[existingIndex].quantity + 1,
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

      // Synced backend cart flow
      (async () => {
        setIsSyncing(true);
        try {
          let lastParked: ParkedCartSummary | null = null;
          for (const product of validProducts) {
            let resolvedVendorId: string | undefined = (product as ProductItem).store?.id;
            if (!resolvedVendorId) {
              try {
                const detail = await productDetailApi.getProductById(product.id);
                resolvedVendorId = detail.store?.id;
              } catch (error) {
                showToast(
                  `Could not load store details for ${product.name}: ${getApiErrorMessage(error)}`,
                  'error',
                );
                continue;
              }
            }

            if (!resolvedVendorId) {
              showDialog(
                'Unable to add item',
                `Could not determine the store for ${product.name}.`,
              );
              continue;
            }

            const result = await cartApi.addItem({
              vendorId: resolvedVendorId,
              productId: product.id,
              qty: 1,
            });
            applyCartView(result.cart);
            if (result.parked) {
              lastParked = result.parked;
            }
          }

          if (lastParked) {
            showToast(
              `Added to cart. Previous basket from ${lastParked.storeName} was saved.`,
              'info',
            );
          } else {
            showToast(
              validProducts.length === 1 ? 'Added to cart.' : 'Items added to cart.',
              'success',
            );
          }
        } catch (error) {
          const message = getApiErrorMessage(error, 'Unable to add item to cart right now.');
          showToast(message, 'error');
        } finally {
          setIsSyncing(false);
        }
      })();
    },
    [applyCartView, isCustomer, showDialog, showToast],
  );

  const addProduct = useCallback(
    (product: ProductItem) => {
      addProducts([product]);
    },
    [addProducts],
  );

  const updateQuantity = useCallback(
    (id: string, delta: number) => {
      const target = items.find((item) => item.key === id || item.productId === id);
      if (!target) {
        return;
      }

      const nextQty = Math.max(0, Math.min(20, target.quantity + delta));
      if (target.quantity + delta > 20) {
        showToast('Maximum 20 units per item.', 'info');
        return;
      }

      // Optimistic local update
      setItems((current) =>
        current
          .map((item) =>
            item.key === target.key ? { ...item, quantity: nextQty } : item,
          )
          .filter((item) => item.quantity > 0),
      );

      if (!isCustomer) {
        return;
      }

      (async () => {
        try {
          const updated =
            nextQty === 0
              ? await cartApi.removeItem(target.productId)
              : await cartApi.updateItem(target.productId, nextQty);
          applyCartView(updated);
        } catch (error) {
          const refreshed = await refreshCart(undefined, false);
          if (!refreshed) {
            setItems(items);
          }
          const message = getApiErrorMessage(error, 'Unable to update item quantity.');
          showToast(message, 'error');
        }
      })();
    },
    [applyCartView, isCustomer, items, refreshCart, showToast],
  );

  const removeProduct = useCallback(
    (id: string) => {
      const target = items.find((item) => item.key === id || item.productId === id);
      if (!isCustomer || !target) {
        setItems((current) =>
          current.filter((item) => item.key !== id && item.productId !== id),
        );
        return;
      }

      (async () => {
        try {
          const updated = await cartApi.removeItem(target.productId);
          applyCartView(updated);
        } catch (error) {
          showToast(getApiErrorMessage(error, 'Unable to remove this item from your cart.'), 'error');
        }
      })();
    },
    [applyCartView, isCustomer, items, showToast],
  );

  const clearCart = useCallback(() => {
    if (!isCustomer) {
      setItems([]);
      setServerPricing(null);
      setHasIssues(false);
      return;
    }

    (async () => {
      try {
        const updated = await cartApi.clearCart();
        applyCartView(updated);
      } catch (error) {
        showToast(getApiErrorMessage(error, 'Unable to clear your cart.'), 'error');
      }
    })();
  }, [applyCartView, isCustomer, showToast]);

  const itemCount = items.reduce((total, item) => total + item.quantity, 0);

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
      addProduct,
      addProducts,
      updateQuantity,
      removeProduct,
      clearCart,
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
      addProduct,
      addProducts,
      updateQuantity,
      removeProduct,
      clearCart,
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
