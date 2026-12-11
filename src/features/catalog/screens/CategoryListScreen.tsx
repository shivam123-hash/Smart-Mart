import React, { useEffect, useRef } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { View, StyleSheet, ScrollView, Image, StatusBar, Animated } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getCategoryImage } from '../../home/services/homeApi';
import { useCart } from '../../cart/context/CartContext';

const CATEGORIES = [
  { id: '1', name: 'Fresh\nFruits', aisleKey: 'fruits', image: getCategoryImage('fruits') },
  { id: '2', name: 'Fresh\nVegetables', aisleKey: 'vegetables', image: getCategoryImage('vegetables') },
  { id: '3', name: 'Dairy &\nEggs', aisleKey: 'dairy', image: getCategoryImage('dairy') },
  { id: '4', name: 'Bakery', aisleKey: 'bakery', image: getCategoryImage('bakery') },
  { id: '5', name: 'Beverages', aisleKey: 'beverages', image: getCategoryImage('beverages') },
  { id: '6', name: 'Snacks &\nNamkeen', aisleKey: 'snacks', image: getCategoryImage('snacks') },
  { id: '7', name: 'Staples &\nGrains', aisleKey: 'staples', image: getCategoryImage('staples') },
  { id: '8', name: 'Frozen\nFoods', aisleKey: 'frozen', image: getCategoryImage('frozen') },
  { id: '9', name: 'Home &\nElectronics', aisleKey: 'electronics', image: getCategoryImage('electronics') },
];

const CategoryListScreen = ({ navigation, route }: any) => {
  const insets = useSafeAreaInsets();
  const { itemCount } = useCart();
  const passedCategories = route?.params?.products;
  const categories =
    Array.isArray(passedCategories) && passedCategories.length > 0
      ? passedCategories
      : CATEGORIES;

  // Staggered entrance animation
  const itemAnims = useRef(
    categories.map(() => new Animated.Value(0))
  ).current;

  useEffect(() => {
    const animations = itemAnims.map((anim: Animated.Value, index: number) =>
      Animated.timing(anim, {
        toValue: 1,
        duration: 400,
        delay: index * 50,
        useNativeDriver: true,
      })
    );
    Animated.stagger(35, animations).start();
  }, [itemAnims]);

  const getItemStyle = (index: number) => {
    const anim = itemAnims[index];
    if (!anim) {
      return {};
    }
    return {
      opacity: anim,
      transform: [
        {
          translateY: anim.interpolate({
            inputRange: [0, 1],
            outputRange: [24, 0],
          }),
        },
        {
          scale: anim.interpolate({
            inputRange: [0, 1],
            outputRange: [0.9, 1],
          }),
        },
      ],
    };
  };

  const handleCategoryPress = (category: typeof CATEGORIES[0]) => {
    const cleanTitle = category.name.replace('\n', ' ');
    navigation.navigate('ProductListScreen', {
      title: cleanTitle,
      aisleKey: category.aisleKey,
    });
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          activeOpacity={0.7}
        >
          <Icon name="chevron-left" size={26} color="#1a1a1a" />
        </TouchableOpacity>

        <LocalizedText style={styles.headerTitle}>All Categories</LocalizedText>

        <TouchableOpacity
          style={styles.cartIconWrapper}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('CartScreen')}
        >
          <View style={styles.cartButton}>
            <Icon name="shopping-bag" size={20} color="#1a1a1a" />
            <View style={styles.cartBadge}>
              <LocalizedText style={styles.cartBadgeText}>{String(itemCount)}</LocalizedText>
            </View>
          </View>
        </TouchableOpacity>
      </View>

      {/* Categories Grid */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 30 },
        ]}
      >
        <View style={styles.grid}>
          {categories.map((item: typeof CATEGORIES[0], index: number) => (
            <Animated.View
              key={item.id}
              style={[styles.categoryWrapper, getItemStyle(index)]}
            >
              <TouchableOpacity
                style={styles.categoryItem}
                activeOpacity={0.8}
                onPress={() => handleCategoryPress(item)}
              >
                <View style={styles.imageContainer}>
                  <Image
                    source={{ uri: item.image }}
                    style={styles.categoryImage}
                    resizeMode="contain"
                  />
                </View>
                <LocalizedText style={styles.categoryText}>{item.name}</LocalizedText>
              </TouchableOpacity>
            </Animated.View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f0f0f0',
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  headerTitle: {
    flex: 1,
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    textAlign: 'center',
    marginHorizontal: 8,
  },
  cartIconWrapper: {
    padding: 2,
  },
  cartButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 4,
    position: 'relative',
  },
  cartBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    backgroundColor: '#ff4d4f',
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  cartBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: 'Poppins-Bold',
  },
  scrollContent: {
    paddingTop: 20,
    paddingHorizontal: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  categoryWrapper: {
    width: '25%',
    alignItems: 'center',
    marginBottom: 28,
  },
  categoryItem: {
    width: '100%',
    alignItems: 'center',
  },
  imageContainer: {
    width: 72,
    height: 72,
    backgroundColor: '#f8f8f8',
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
    // subtle shadow
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  categoryImage: {
    width: 46,
    height: 46,
  },
  categoryText: {
    fontSize: 12,
    fontFamily: 'Poppins-Medium',
    color: '#1a1a1a',
    textAlign: 'center',
    lineHeight: 16,
  },
});

export default CategoryListScreen;