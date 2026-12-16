import React, { ReactNode, useRef } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import TouchableOpacity from '../AnimatedTouchableOpacity';
import { useSharedTransition } from './SharedTransitionContext';

interface ProductDetailPressableProps {
  item: {
    id?: string | number;
    productId?: string;
    name: string;
    size?: string;
    price?: string | number;
    originalPrice?: string | number;
    image?: string;
    images?: string[];
    quantity?: number;
    qty?: number;
  };
  children: ReactNode;
  style?: ViewStyle;
  onOpen?: (openProduct: () => void) => void;
  accessibilityLabel?: string;
}

const ProductDetailPressable = ({
  item,
  children,
  style,
  onOpen,
  accessibilityLabel,
}: ProductDetailPressableProps) => {
  const cardRef = useRef<React.ElementRef<typeof View>>(null);
  const { openProduct } = useSharedTransition();

  const handlePress = () => {
    cardRef.current?.measureInWindow((x, y, width, height) => {
      const openSelectedProduct = () => {
        const normalizedId = item.id ?? item.productId;
        const normalizedPrice =
          typeof item.price === 'number' ? `₹${item.price}` : item.price;
        const normalizedOriginal =
          typeof item.originalPrice === 'number'
            ? `₹${item.originalPrice}`
            : item.originalPrice;
        openProduct(
          {
            ...item,
            ...(normalizedId !== undefined ? { id: normalizedId } : {}),
            ...(normalizedPrice !== undefined ? { price: normalizedPrice } : {}),
            ...(normalizedOriginal !== undefined
              ? { originalPrice: normalizedOriginal }
              : {}),
          },
          { x, y, width, height },
        );
      };

      if (onOpen) {
        onOpen(openSelectedProduct);
      } else {
        openSelectedProduct();
      }
    });
  };

  return (
    <TouchableOpacity
      style={style}
      onPress={handlePress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `View ${item.name} details`}
    >
      <View ref={cardRef} collapsable={false} style={styles.content}>
        {children}
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  content: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
});

export default ProductDetailPressable;
