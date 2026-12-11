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
  const { addProduct } = useCart();
  const { isFavorite, toggleFavorite } = useWishlist();
  const favorited = isFavorite(item.id);
  const resolvedImage = resolveMediaUrl(item.image) || FALLBACK_IMAGE;
  const [imageUri, setImageUri] = useState(resolvedImage);
  const [justAdded, setJustAdded] = useState(false);
  const heartScale = useRef(new Animated.Value(1)).current;
  const addScale = useRef(new Animated.Value(1)).current;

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
            <TouchableOpacity
              style={[styles.addButton, justAdded && styles.addButtonDone]}
              onPress={handleAddPress}
              activeOpacity={0.8}
            >
              <LocalizedText style={styles.addButtonText}>
                {justAdded ? 'Added' : 'Add'}
              </LocalizedText>
            </TouchableOpacity>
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
});

export default SharedProductCard;
