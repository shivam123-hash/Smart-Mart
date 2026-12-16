import React, { useState, useRef, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { View, StyleSheet, ScrollView, RefreshControl, StatusBar, Animated, Dimensions, FlatList, Keyboard, TextInput as NativeTextInput } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { SharedProductCard } from '../../../shared/components/sharedTransition';
import { ProductGridSkeleton } from '../../../shared/components/ShimmerSkeleton';
import { AnimatedCardEntrance } from '../../../shared/components/AnimatedCardEntrance';
import { homeApi, mapMarketProductToCard } from '../../home/services/homeApi';

const { width } = Dimensions.get('window');
const CARD_GAP = 12;
const HORIZONTAL_PADDING = 16;
const CARD_WIDTH = (width - HORIZONTAL_PADDING * 2 - CARD_GAP) / 2;

const ALL_PRODUCTS: any[] = [];

const RECENT_SEARCHES_KEY = '@smartmart/recent_searches';
const FALLBACK_POPULAR_SEARCHES = ['Fresh Fruits', 'Dairy', 'Rice & Dal', 'Snacks', 'Oil', 'Tea'];

const PRICE_BOUNDS_PAISE: Record<string, { minPrice?: number; maxPrice?: number }> = {
  All: {},
  'Under ₹50': { maxPrice: 4999 },
  '₹50 - ₹150': { minPrice: 5000, maxPrice: 15000 },
  '₹150 - ₹500': { minPrice: 15001, maxPrice: 50000 },
  'Above ₹500': { minPrice: 50001 },
};

const SORT_QUERY_PARAM: Record<SortOption, string | undefined> = {
  Relevance: undefined,
  'Price: Low to High': 'price',
  'Price: High to Low': '-price',
  'Best Discount': '-discountPct',
};

const FILTER_CATEGORIES = ['All', 'Fruits', 'Vegetables', 'Dairy', 'Bakery', 'Beverages', 'Snacks', 'Staples', 'Frozen', 'Electronics'];
const PRICE_RANGES = ['All', 'Under ₹50', '₹50 - ₹150', '₹150 - ₹500', 'Above ₹500'];
const SORT_OPTIONS = ['Relevance', 'Price: Low to High', 'Price: High to Low', 'Best Discount'] as const;
type SortOption = (typeof SORT_OPTIONS)[number];

const SearchAndFilterScreen = ({ navigation, route }: any) => {
  const insets = useSafeAreaInsets();
  const searchInputRef = useRef<React.ElementRef<typeof NativeTextInput>>(null);
  const openFiltersParam = Boolean(route?.params?.openFilters);

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedPrice, setSelectedPrice] = useState('All');
  const [selectedSort, setSelectedSort] = useState<SortOption>('Relevance');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [popularSearches, setPopularSearches] = useState<string[]>(FALLBACK_POPULAR_SEARCHES);
  const [showFilters, setShowFilters] = useState(openFiltersParam);
  const [allProducts, setAllProducts] = useState<any[]>(ALL_PRODUCTS);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [results, setResults] = useState<any[]>([]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(RECENT_SEARCHES_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentSearches(parsed.filter((item): item is string => typeof item === 'string'));
        }
      })
      .catch(() => {});
    homeApi
      .getPopularSearches()
      .then((res) => {
        if (!active) return;
        const terms = (res.terms || [])
          .map((t) => t.term?.trim())
          .filter((term): term is string => Boolean(term));
        if (terms.length > 0) {
          setPopularSearches(terms);
        }
      })
      .catch(() => {
        // Keep default suggestions if popular search endpoint is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const trimmed = query.trim();
    const bounds = PRICE_BOUNDS_PAISE[selectedPrice] ?? {};
    const timer = setTimeout(() => {
      setIsLoading(true);
      setSearchError(null);
      homeApi
        .searchProducts({
          q: trimmed.length >= 1 ? trimmed : undefined,
          aisleKey: selectedCategory !== 'All' ? selectedCategory.toLowerCase() : undefined,
          minPrice: bounds.minPrice,
          maxPrice: bounds.maxPrice,
          sort: SORT_QUERY_PARAM[selectedSort],
          limit: 50,
        })
        .then((res) => {
          if (!active) return;
          const mapped = (res.data || []).map((row) => ({
            ...mapMarketProductToCard(row),
            category: row.aisleKey || 'All',
          }));
          setAllProducts(mapped);
        })
        .catch((error) => {
          if (active) {
            setSearchError(getApiErrorMessage(error, 'Could not load search results.'));
          }
        })
        .finally(() => {
          if (active) {
            setIsLoading(false);
            setRefreshing(false);
          }
        });
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, selectedCategory, selectedPrice, selectedSort, retryCount]);

  // Animations
  const headerAnim = useRef(new Animated.Value(0)).current;
  const contentAnim = useRef(new Animated.Value(0)).current;
  const filterAnim = useRef(new Animated.Value(openFiltersParam ? 1 : 0)).current;
  const resultsAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Entrance animation
    Animated.stagger(80, [
      Animated.timing(headerAnim, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
      Animated.timing(contentAnim, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
    ]).start();

    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    if (!openFiltersParam) {
      focusTimer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 300);
    }
    return () => {
      if (focusTimer) clearTimeout(focusTimer);
    };
  }, [contentAnim, headerAnim, openFiltersParam]);

  useEffect(() => {
    // Filter products
    let filtered = [...allProducts];

    if (query.trim()) {
      const q = query.toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q)
      );
    }

    if (selectedCategory !== 'All') {
      filtered = filtered.filter(
        (p) => (p.category || '').toLowerCase() === selectedCategory.toLowerCase(),
      );
    }

    if (selectedPrice !== 'All') {
      filtered = filtered.filter((p) => {
        const price = parseFloat(p.price.replace(/[^0-9.]/g, ''));
        if (selectedPrice === 'Under ₹50') return price < 50;
        if (selectedPrice === '₹50 - ₹150') return price >= 50 && price <= 150;
        if (selectedPrice === '₹150 - ₹500') return price > 150 && price <= 500;
        if (selectedPrice === 'Above ₹500') return price > 500;
        return true;
      });
    }

    if (selectedSort === 'Price: Low to High') {
      filtered.sort(
        (a, b) =>
          parseFloat(a.price.replace(/[^0-9.]/g, '')) -
          parseFloat(b.price.replace(/[^0-9.]/g, '')),
      );
    } else if (selectedSort === 'Price: High to Low') {
      filtered.sort(
        (a, b) =>
          parseFloat(b.price.replace(/[^0-9.]/g, '')) -
          parseFloat(a.price.replace(/[^0-9.]/g, '')),
      );
    } else if (selectedSort === 'Best Discount') {
      filtered.sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0));
    }

    setResults(filtered);

    // Animate results
    resultsAnim.setValue(0);
    Animated.timing(resultsAnim, {
      toValue: 1,
      duration: 350,
      useNativeDriver: true,
    }).start();
  }, [allProducts, query, resultsAnim, selectedCategory, selectedPrice, selectedSort]);

  const toggleFilters = () => {
    const toValue = showFilters ? 0 : 1;
    setShowFilters(!showFilters);

    Animated.spring(filterAnim, {
      toValue,
      friction: 8,
      tension: 50,
      useNativeDriver: true,
    }).start();
  };

  const clearSearch = () => {
    setQuery('');
    searchInputRef.current?.focus();
  };

  const handleRecentPress = (text: string) => {
    setQuery(text);
    setRecentSearches((prev) => {
      const next = [text, ...prev.filter((item) => item !== text)].slice(0, 8);
      void AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
    Keyboard.dismiss();
  };

  const resetAllFilters = () => {
    setQuery('');
    setSelectedCategory('All');
    setSelectedPrice('All');
    setSelectedSort('Relevance');
  };

  const hasQueryOrFilter =
    query.trim().length > 0 ||
    selectedCategory !== 'All' ||
    selectedPrice !== 'All' ||
    selectedSort !== 'Relevance';

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <Animated.View
        style={[
          styles.header,
          {
            opacity: headerAnim,
            transform: [
              {
                translateY: headerAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-20, 0],
                }),
              },
            ],
          },
        ]}
      >
        <BackButton onPress={() => navigation.goBack()} style={styles.backButton} />

        <View style={styles.searchBar}>
          <Icon name="search" size={18} color="#7a7a7a" style={styles.searchIcon} />
          <LocalizedTextInput
            ref={searchInputRef}
            placeholder="Search products..."
            placeholderTextColor="#9e9e9e"
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={clearSearch} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Icon name="x" size={18} color="#9e9e9e" />
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          style={[styles.filterButton, showFilters && styles.filterButtonActive]}
          onPress={toggleFilters}
          activeOpacity={0.85}
        >
          <Icon name="sliders" size={18} color={showFilters ? '#ffffff' : '#258B3E'} />
        </TouchableOpacity>
      </Animated.View>

      {/* Filters Panel */}
      <Animated.View
        style={[
          styles.filtersPanel,
          {
            opacity: filterAnim,
            transform: [
              {
                translateY: filterAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-10, 0],
                }),
              },
            ],
            height: showFilters ? undefined : 0,
            overflow: 'hidden',
          },
        ]}
        pointerEvents={showFilters ? 'auto' : 'none'}
      >
        <LocalizedText style={styles.filterLabel}>Category</LocalizedText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {FILTER_CATEGORIES.map((cat) => (
            <TouchableOpacity
              key={cat}
              style={[styles.chip, selectedCategory === cat && styles.chipActive]}
              onPress={() => setSelectedCategory(cat)}
              activeOpacity={0.8}
            >
              <LocalizedText style={[styles.chipText, selectedCategory === cat && styles.chipTextActive]}>
                {cat}
              </LocalizedText>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <LocalizedText style={[styles.filterLabel, { marginTop: 14 }]}>Price Range</LocalizedText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {PRICE_RANGES.map((range) => (
            <TouchableOpacity
              key={range}
              style={[styles.chip, selectedPrice === range && styles.chipActive]}
              onPress={() => setSelectedPrice(range)}
              activeOpacity={0.8}
            >
              <LocalizedText style={[styles.chipText, selectedPrice === range && styles.chipTextActive]}>
                {range}
              </LocalizedText>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <LocalizedText style={[styles.filterLabel, { marginTop: 14 }]}>Sort By</LocalizedText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {SORT_OPTIONS.map((option) => (
            <TouchableOpacity
              key={option}
              style={[styles.chip, selectedSort === option && styles.chipActive]}
              onPress={() => setSelectedSort(option)}
              activeOpacity={0.8}
            >
              <LocalizedText style={[styles.chipText, selectedSort === option && styles.chipTextActive]}>
                {option}
              </LocalizedText>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </Animated.View>

      <Animated.View
        style={[
          styles.content,
          {
            opacity: contentAnim,
            transform: [
              {
                translateY: contentAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [20, 0],
                }),
              },
            ],
          },
        ]}
      >
        {!hasQueryOrFilter ? (
          // Default state - Recent & Popular
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}
            keyboardShouldPersistTaps="handled"
          >
            {/* Recent Searches */}
            {recentSearches.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <LocalizedText style={styles.sectionTitle}>Recent Searches</LocalizedText>
                  <TouchableOpacity onPress={() => setRecentSearches([])}>
                    <LocalizedText style={styles.clearText}>Clear</LocalizedText>
                  </TouchableOpacity>
                </View>
                <View style={styles.tagsWrap}>
                  {recentSearches.map((item) => (
                  <TouchableOpacity
                    key={item}
                    style={styles.tag}
                    onPress={() => handleRecentPress(item)}
                    activeOpacity={0.8}
                  >
                    <Icon name="clock" size={14} color="#7a7a7a" style={{ marginRight: 6 }} />
                    <LocalizedText style={styles.tagText}>{item}</LocalizedText>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            )}

            {/* Popular Searches */}
            <View style={styles.section}>
              <LocalizedText style={styles.sectionTitle}>Popular Searches</LocalizedText>
              <View style={styles.tagsWrap}>
                {popularSearches.map((item) => (
                  <TouchableOpacity
                    key={item}
                    style={styles.tag}
                    onPress={() => handleRecentPress(item)}
                    activeOpacity={0.8}
                  >
                    <Icon name="trending-up" size={14} color="#258B3E" style={{ marginRight: 6 }} />
                    <LocalizedText style={styles.tagText}>{item}</LocalizedText>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </ScrollView>
        ) : (
          // Results
          <Animated.View style={{ flex: 1, opacity: resultsAnim }}>
            <View style={styles.resultsHeader}>
              <LocalizedText style={styles.resultsCount}>
                {results.length} {results.length === 1 ? 'result' : 'results'} found
              </LocalizedText>
            </View>
            {searchError && (
              <View style={styles.searchErrorBanner} accessibilityLiveRegion="polite">
                <Icon name="alert-circle" size={16} color="#b91c1c" />
                <LocalizedText style={styles.searchErrorText}>{searchError}</LocalizedText>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => setRetryCount((count) => count + 1)}
                >
                  <LocalizedText style={styles.searchRetryText}>Retry</LocalizedText>
                </TouchableOpacity>
              </View>
            )}

            {isLoading ? (
              <ProductGridSkeleton count={6} />
            ) : results.length === 0 ? (
              <View style={styles.emptyContainer}>
                <View style={styles.emptyIconWrapper}>
                  <Icon name="search" size={42} color="#258B3E" />
                </View>
                <LocalizedText style={styles.emptyTitle}>No products found</LocalizedText>
                <LocalizedText style={styles.emptySubtitle}>
                  Try a different keyword or adjust the filters
                </LocalizedText>
                <TouchableOpacity
                  onPress={resetAllFilters}
                  style={[styles.chip, styles.chipActive, { marginTop: 16 }]}
                  activeOpacity={0.85}
                >
                  <LocalizedText style={styles.chipTextActive}>Clear Filters</LocalizedText>
                </TouchableOpacity>
              </View>
            ) : (
              <FlatList
                data={results}
                keyExtractor={(item) => item.id}
                numColumns={2}
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => {
                      setRefreshing(true);
                      setRetryCount((n) => n + 1);
                    }}
                    colors={['#258B3E']}
                    tintColor="#258B3E"
                  />
                }
                contentContainerStyle={[
                  styles.gridContent,
                  { paddingBottom: insets.bottom + 24 },
                ]}
                columnWrapperStyle={styles.gridRow}
                renderItem={({ item, index }) => (
                  <AnimatedCardEntrance index={index} style={styles.cardWrapper}>
                    <SharedProductCard
                      item={item}
                      style={styles.gridCard}
                    />
                  </AnimatedCardEntrance>
                )}
              />
            )}
          </Animated.View>
        )}
      </Animated.View>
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
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f0f0f0',
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f5f6f8',
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 46,
    marginRight: 10,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: 'Poppins-Regular',
    color: '#1a1a1a',
    height: '100%',
  },
  filterButton: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#EAF5ED',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EAF5ED',
  },
  filterButtonActive: {
    backgroundColor: '#258B3E',
    borderColor: '#258B3E',
  },
  filtersPanel: {
    backgroundColor: '#fafafa',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f0f0f0',
  },
  filterLabel: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
    marginBottom: 10,
  },
  chipsRow: {
    paddingRight: 16,
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8ece9',
    marginRight: 10,
  },
  chipActive: {
    backgroundColor: '#258B3E',
    borderColor: '#258B3E',
  },
  chipText: {
    fontSize: 13,
    fontFamily: 'Poppins-Medium',
    color: '#4a4a4a',
  },
  chipTextActive: {
    color: '#ffffff',
  },
  content: {
    flex: 1,
  },
  section: {
    paddingHorizontal: 20,
    marginTop: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  clearText: {
    fontSize: 13,
    fontFamily: 'Poppins-Medium',
    color: '#258B3E',
  },
  tagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f5f6f8',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    marginRight: 10,
    marginBottom: 10,
  },
  tagText: {
    fontSize: 13,
    fontFamily: 'Poppins-Medium',
    color: '#1a1a1a',
  },
  resultsHeader: {
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  resultsCount: {
    fontSize: 14,
    fontFamily: 'Poppins-Medium',
    color: '#7a7a7a',
  },
  gridContent: {
    paddingHorizontal: HORIZONTAL_PADDING,
  },
  gridRow: {
    justifyContent: 'space-between',
    marginBottom: CARD_GAP,
  },
  cardWrapper: {
    width: CARD_WIDTH,
  },
  gridCard: {
    width: '100%',
    marginRight: 0,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyIconWrapper: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: 'rgba(85, 204, 112, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 8,
  },
  searchErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: HORIZONTAL_PADDING,
    marginBottom: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fef2f2',
  },
  searchErrorText: {
    flex: 1,
    color: '#991b1b',
    fontSize: 12,
    fontFamily: 'Poppins-Medium',
  },
  searchRetryText: {
    color: '#1A632C',
    fontSize: 12,
    fontFamily: 'Poppins-Bold',
  },
  emptySubtitle: {
    fontSize: 14,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    textAlign: 'center',
    lineHeight: 22,
  },
});

export default SearchAndFilterScreen;