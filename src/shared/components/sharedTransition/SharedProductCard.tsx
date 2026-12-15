import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../i18n/LocalizedText';
import { View, StyleSheet, Image, Dimensions, ViewStyle, Animated } from 'react-native';
import TouchableOpacity from '../AnimatedTouchableOpacity';
import Icon from '@react-native-vector-icons/feather';
import { useSharedTransition } from './SharedTransitionContext';
import { useCart } from '../../../features/cart/context/CartContext';
import { useWishlist } from '../../../features/catalog/context/WishlistContext';
import { resolveMediaUrl } from '../../api/apiClient';

const FALLBACK_IMAGE = 'https://cdn-icons-png.flaticon.com/512/3194/3194591.png';

const { width } = Dimensions.get('window');

export interface ProductItem {
  id: string;
  name: string;
  size?: string;
  price: string;
  originalPrice?: string;
  image: string;
  images?: string[];
  [key: string]: any;
}

interface SharedProductCardProps {
  item: ProductItem;
  style?: ViewStyle;
  onPress?: () => void;
  onAdd?: (item: ProductItem) => void;
  onFavorite?: (item: ProductItem) => void;
}

export const SharedProductCard: React.FC<SharedProductCardProps> = ({
  item,
  style,
  onPress,
  onAdd,
  onFavorite,
}) => {
  const cardRef = useRef<any>(null);
  const { openProduct } = useSharedTransition();
  const { items: cartItems, addProduct, updateQuantity } = useCart();
  const { isFavorite, toggleFavorite } = useWishlist();
  const cartEntry = cartItems.find(
    (entry) => entry.productId === item.id || entry.key === item.id,
  );
  const cartQty = cartEntry?.quantity ?? 0;
  const favorited = isFavorite(item.id);
  const resolvedImage = resolveMediaUrl(item.image) || FALLBACK_IMAGE;
  const [imageUri, setImageUri] = useState(resolvedImage);
  const [justAdded, setJustAdded] = useState(false);
  const heartScale = useRef(new Animated.Value(1)).current;
  const addScale = useRef(new Animated.Value(1)).current;
  const qtyPopScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (cartQty <= 0) return;
    qtyPopScale.setValue(0.78);
    Animated.spring(qtyPopScale, {
      toValue: 1,
      damping: 14,
      stiffness: 280,
      mass: 0.6,
      useNativeDriver: true,
    }).start();
  }, [cartQty, qtyPopScale]);

  useEffect(() => {
    setImageUri(resolvedImage);
  }, [resolvedImage]);

  const handleHeartPress = () => {
    Animated.sequence([
      Animated.spring(heartScale, {
        toValue: 1.32,
        friction: 4,
        tension: 180,
        useNativeDriver: true,
      }),
      Animated.spring(heartScale, {
        toValue: 1,
        friction: 5,
        tension: 140,
        useNativeDriver: true,
      }),
    ]).start();
    if (onFavorite) {
      onFavorite(item);
    } else {
      toggleFavorite(item);
    }
  };

  const handleAddPress = () => {
    Animated.sequence([
      Animated.spring(addScale, {
        toValue: 0.88,
        friction: 6,
        tension: 220,
        useNativeDriver: true,
      }),
      Animated.spring(addScale, {
        toValue: 1,
        friction: 4,
        tension: 160,
        useNativeDriver: true,
      }),
    ]).start();
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 900);
    if (onAdd) {
      onAdd(item);
    } else {
      addProduct(item);
    }
  };

  const handleCardPress = () => {
    if (onPress) {
      onPress();
      return;
    }

    // Measure exact screen coordinates in window
    cardRef.current?.measureInWindow((x: number, y: number, cardWidth: number, cardHeight: number) => {
      openProduct(item, {
        x,
        y,
        width: cardWidth,
        height: cardHeight,
      });
    });
  };

  return (
    <View ref={cardRef} collapsable={false}>
      <TouchableOpacity
        style={[styles.productCard, style]}
        onPress={handleCardPress}
        activeOpacity={0.88}
      >
        {item.discountPct ? (
          <View style={styles.discountPill}>
            <LocalizedText style={styles.discountPillText}>{`${item.discountPct}% OFF`}</LocalizedText>
          </View>
        ) : typeof item.availableQty === 'number' && item.availableQty > 0 && item.availableQty <= 5 ? (
          <View style={[styles.discountPill, { backgroundColor: '#fffbeb' }]}>
            <LocalizedText style={[styles.discountPillText, { color: '#d97706' }]}>
              {`Only ${item.availableQty} left`}
            </LocalizedText>
          </View>
        ) : null}

        <TouchableOpacity
          style={styles.favoriteIcon}
          onPress={handleHeartPress}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Animated.View style={{ transform: [{ scale: heartScale }] }}>
            <Icon name="heart" size={18} color={favorited ? '#ff4d4f' : '#1a1a1a'} />
          </Animated.View>
        </TouchableOpacity>

        <View style={styles.productImageContainer}>
          <Image
            source={{ uri: imageUri }}
            style={styles.productImage}
            resizeMode="contain"
            onError={() => {
              if (imageUri !== FALLBACK_IMAGE) {
                setImageUri(FALLBACK_IMAGE);
              }
            }}
          />
        </View>

        <LocalizedText style={styles.productName} numberOfLines={2}>
          {item.name}
        </LocalizedText>
        {item.size ? <LocalizedText style={styles.productSize}>{item.size}</LocalizedText> : null}

        <View style={styles.priceRow}>
          <View style={styles.priceContainer}>
            <LocalizedText style={styles.currentPrice}>{item.price}</LocalizedText>
            {item.originalPrice ? (
              <LocalizedText style={styles.originalPrice}>{item.originalPrice}</LocalizedText>
            ) : null}
          </View>
          <Animated.View style={{ transform: [{ scale: addScale }] }}>
            {cartQty > 0 && cartEntry ? (
              <View style={styles.stepperContainer}>
                <TouchableOpacity
                  style={styles.stepperBtn}
                  onPress={() => updateQuantity(cartEntry.key, -1)}
                  activeOpacity={0.75}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 2 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Decrease ${item.name} quantity`}
                >
                  <Icon name="minus" size={13} color="#ffffff" />
                </TouchableOpacity>
                <Animated.View style={{ transform: [{ scale: qtyPopScale }] }}>
                  <LocalizedText style={styles.stepperQty}>{String(cartQty)}</LocalizedText>
                </Animated.View>
                <TouchableOpacity
                  style={styles.stepperBtn}
                  onPress={() => updateQuantity(cartEntry.key, 1)}
                  activeOpacity={0.75}
                  hitSlop={{ top: 6, bottom: 6, left: 2, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Increase ${item.name} quantity`}
                >
                  <Icon name="plus" size={13} color="#ffffff" />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.addButton, justAdded && styles.addButtonDone]}
                onPress={handleAddPress}
                activeOpacity={0.8}
              >
                <LocalizedText style={styles.addButtonText}>Add</LocalizedText>
              </TouchableOpacity>
            )}
          </Animated.View>
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  productCard: {
    width: (width - 55) / 2,
    backgroundColor: '#f8f8f8',
    borderRadius: 20,
    padding: 15,
    marginRight: 15,
  },
  favoriteIcon: {
    position: 'absolute',
    top: 15,
    right: 15,
    zIndex: 1,
  },
  discountPill: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: '#EAF5ED',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    zIndex: 1,
  },
  discountPillText: {
    color: '#258B3E',
    fontSize: 10,
    fontFamily: 'Poppins-Bold',
  },
  productImageContainer: {
    height: 110,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  productImage: {
    width: '100%',
    height: '100%',
  },
  productName: {
    fontSize: 14,
    fontFamily: 'Poppins-Medium',
    color: '#1a1a1a',
    height: 40,
    marginBottom: 5,
  },
  productSize: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    marginBottom: 10,
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  currentPrice: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginRight: 8,
  },
  originalPrice: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    textDecorationLine: 'line-through',
  },
  addButton: {
    backgroundColor: '#258B3E',
    paddingHorizontal: 15,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addButtonDone: {
    backgroundColor: '#1A632C',
  },
  addButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Poppins-Medium',
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#258B3E',
    borderRadius: 8,
    height: 30,
    minWidth: 74,
    paddingHorizontal: 4,
  },
  stepperBtn: {
    width: 22,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperQty: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Poppins-SemiBold',
    paddingHorizontal: 4,
    includeFontPadding: false,
  },
});

export default SharedProductCard;
