import React, { useState, useRef, useEffect, useMemo } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { Alert, View, StyleSheet, ScrollView, RefreshControl, StatusBar, Animated, Easing, LayoutAnimation, Linking, Platform, UIManager } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supportApi } from '../services/supportApi';
import { getFallbackFaqs } from '../services/supportApi';
import type { Faq, FaqCategory } from '../services/supportApi';
import { useAuth } from '../../auth/context/AuthContext';
import { ApiError, getApiErrorMessage } from '../../../shared/api/apiClient';
import { ListRowsSkeleton } from '../../../shared/components/ShimmerSkeleton';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type CategoryId = 'all' | FaqCategory;

const CATEGORIES: { id: CategoryId; label: string; icon: string; color: string }[] = [
  { id: 'all', label: 'All', icon: 'grid', color: '#258B3E' },
  { id: 'orders', label: 'Orders', icon: 'package', color: '#258B3E' },
  { id: 'payments', label: 'Payments', icon: 'credit-card', color: '#9B59B6' },
  { id: 'delivery', label: 'Delivery', icon: 'truck', color: '#4A90E2' },
  { id: 'account', label: 'Account', icon: 'user', color: '#F39C12' },
];

const CONTACT_OPTIONS = [
  { id: 'chat', title: 'Live Chat', subtitle: 'Replies in 2 mins', icon: 'message-circle', color: '#258B3E' },
  { id: 'call', title: 'Call Us', subtitle: '9 AM - 9 PM', icon: 'phone', color: '#4A90E2' },
  { id: 'email', title: 'Email', subtitle: 'Within 24 hrs', icon: 'mail', color: '#F39C12' },
];

/* ----------------------------- FAQ ITEM ----------------------------- */

const FaqItem = ({
  faq,
  isOpen,
  isLast,
  onToggle,
}: {
  faq: Faq;
  isOpen: boolean;
  isLast: boolean;
  onToggle: () => void;
}) => {
  const rotate = useRef(new Animated.Value(isOpen ? 1 : 0)).current;
  const fade = useRef(new Animated.Value(isOpen ? 1 : 0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(rotate, {
        toValue: isOpen ? 1 : 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(fade, {
        toValue: isOpen ? 1 : 0,
        duration: 260,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fade, isOpen, rotate]);

  return (
    <View style={!isLast && styles.faqDivider}>
      <TouchableOpacity
        style={styles.faqHeader}
        activeOpacity={0.75}
        onPress={onToggle}
      >
        <LocalizedText style={[styles.faqQuestion, isOpen && styles.faqQuestionOpen]}>
          {faq.question}
        </LocalizedText>
        <Animated.View
          style={{
            transform: [
              {
                rotate: rotate.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0deg', '180deg'],
                }),
              },
            ],
          }}
        >
          <Icon name="chevron-down" size={20} color={isOpen ? '#258B3E' : '#c0c0c0'} />
        </Animated.View>
      </TouchableOpacity>

      {isOpen && (
        <Animated.View style={[styles.faqBody, { opacity: fade }]}>
          <LocalizedText style={styles.faqAnswer}>{faq.answer}</LocalizedText>
        </Animated.View>
      )}
    </View>
  );
};

/* ------------------------------ SCREEN ------------------------------ */

const HelpScreen = ({ navigation }: any) => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryId>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [faqLoading, setFaqLoading] = useState(true);
  const [faqErrorMessage, setFaqErrorMessage] = useState<string | null>(null);
  const [supportPhone, setSupportPhone] = useState<string | null>(null);
  const [supportEmail, setSupportEmail] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const faqAudience = user?.role === 'delivery' ? 'delivery' : 'customer';

  // Animations
  const headerAnim = useRef(new Animated.Value(0)).current;
  const searchAnim = useRef(new Animated.Value(0)).current;
  const contactAnims = useRef(CONTACT_OPTIONS.map(() => new Animated.Value(0))).current;
  const faqAnim = useRef(new Animated.Value(0)).current;
  const orderHelpAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let active = true;

    supportApi
      .getFaqs(faqAudience)
      .then((items) => {
        if (active) {
          setFaqs(items);
          setFaqErrorMessage(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setFaqs(getFallbackFaqs(faqAudience));
          const reason =
            error instanceof ApiError && error.status === 404
              ? 'The online FAQ service could not be found (HTTP 404).'
              : getApiErrorMessage(error, 'Please try again later.');
          setFaqErrorMessage(
            `Could not load online FAQs. ${reason} Showing saved help articles instead.`,
          );
        }
      })
      .finally(() => {
        if (active) {
          setFaqLoading(false);
          setRefreshing(false);
        }
      });

    supportApi
      .getPublicSettings()
      .then((settings) => {
        if (!active) return;
        setSupportPhone(settings.supportPhone);
        setSupportEmail(settings.supportEmail);
      })
      .catch((error: unknown) => {
        if (active) {
          Alert.alert(
            'Support contacts unavailable',
            error instanceof Error ? error.message : 'Please try again later.',
          );
        }
      });

    return () => {
      active = false;
    };
  }, [faqAudience, reloadNonce]);

  useEffect(() => {
    Animated.stagger(70, [
      Animated.timing(headerAnim, {
        toValue: 1,
        duration: 380,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(searchAnim, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
    ]).start();

    const anims = contactAnims.map((anim, index) =>
      Animated.spring(anim, {
        toValue: 1,
        friction: 7,
        tension: 50,
        delay: 200 + index * 80,
        useNativeDriver: true,
      })
    );
    Animated.stagger(40, anims).start();

    Animated.timing(faqAnim, {
      toValue: 1,
      duration: 420,
      delay: 480,
      useNativeDriver: true,
    }).start();

    Animated.timing(orderHelpAnim, {
      toValue: 1,
      duration: 400,
      delay: 620,
      useNativeDriver: true,
    }).start();
  }, [contactAnims, faqAnim, headerAnim, orderHelpAnim, searchAnim]);

  const filteredFaqs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return faqs.filter((f) => {
      const matchCat = category === 'all' || f.category === category;
      const matchQuery =
        !q || f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [faqs, query, category]);

  const animateLayout = () =>
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

  const handleToggle = (id: string) => {
    animateLayout();
    setOpenId((prev) => (prev === id ? null : id));
  };

  const handleCategory = (id: CategoryId) => {
    animateLayout();
    setCategory(id);
    setOpenId(null);
  };

  const handleSearch = (text: string) => {
    animateLayout();
    setQuery(text);
    setOpenId(null);
  };

  const handleContact = (id: string) => {
    switch (id) {
      case 'chat':
        navigation.navigate('LiveChatScreen');
        break;
      case 'call':
        if (!supportPhone) {
          Alert.alert('Support phone unavailable', 'Please try again later.');
          break;
        }
        Linking.openURL(`tel:${supportPhone}`).catch((error: unknown) => {
          Alert.alert(
            'Unable to start call',
            error instanceof Error ? error.message : 'Please try again.',
          );
        });
        break;
      case 'email':
        if (!supportEmail) {
          Alert.alert('Support email unavailable', 'Please try again later.');
          break;
        }
        Linking.openURL(
          `mailto:${supportEmail}?subject=${encodeURIComponent('Help needed')}`,
        ).catch((error: unknown) => {
          Alert.alert(
            'Unable to open email',
            error instanceof Error ? error.message : 'Please try again.',
          );
        });
        break;
    }
  };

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
                  outputRange: [-16, 0],
                }),
              },
            ],
          },
        ]}
      >
        <BackButton onPress={() => navigation.goBack()} />
        <LocalizedText style={styles.headerTitle}>Help & Support</LocalizedText>
        <View style={{ width: 40 }} />
      </Animated.View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              setReloadNonce((n) => n + 1);
            }}
            colors={['#258B3E']}
            tintColor="#258B3E"
          />
        }
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 30 },
        ]}
      >
        {/* Search */}
        <Animated.View
          style={{
            opacity: searchAnim,
            transform: [
              {
                translateY: searchAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [16, 0],
                }),
              },
            ],
          }}
        >
          <LocalizedText style={styles.greetTitle}>How can we help you?</LocalizedText>
          <View style={styles.searchWrapper}>
            <Icon name="search" size={18} color="#9e9e9e" style={{ marginRight: 12 }} />
            <LocalizedTextInput
              style={styles.searchInput}
              placeholder="Search for answers"
              placeholderTextColor="#9e9e9e"
              value={query}
              onChangeText={handleSearch}
              returnKeyType="search"
            />
            {query.length > 0 && (
              <TouchableOpacity
                onPress={() => handleSearch('')}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Icon name="x" size={18} color="#9e9e9e" />
              </TouchableOpacity>
            )}
          </View>
        </Animated.View>

        {/* Contact options */}
        <View style={styles.contactRow}>
          {CONTACT_OPTIONS.map((opt, index) => {
            const anim = contactAnims[index];
            return (
              <Animated.View
                key={opt.id}
                style={[
                  styles.contactCol,
                  {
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
                          outputRange: [0.94, 1],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <TouchableOpacity
                  style={styles.contactCard}
                  activeOpacity={0.85}
                  onPress={() => handleContact(opt.id)}
                >
                  <View
                    style={[styles.contactIcon, { backgroundColor: `${opt.color}15` }]}
                  >
                    <Icon name={opt.icon as any} size={22} color={opt.color} />
                  </View>
                  <LocalizedText style={styles.contactTitle}>{opt.title}</LocalizedText>
                  <LocalizedText style={styles.contactSubtitle}>{opt.subtitle}</LocalizedText>
                </TouchableOpacity>
              </Animated.View>
            );
          })}
        </View>

        {/* FAQs */}
        <Animated.View
          style={{
            opacity: faqAnim,
            transform: [
              {
                translateY: faqAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [20, 0],
                }),
              },
            ],
          }}
        >
          <LocalizedText style={styles.sectionTitle}>Frequently Asked Questions</LocalizedText>
          {faqErrorMessage && (
            <View style={styles.faqFallbackNotice} accessibilityLiveRegion="polite">
              <LocalizedText style={styles.faqFallbackText}>
                {faqErrorMessage}
              </LocalizedText>
            </View>
          )}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRow}
          >
            {CATEGORIES.map((c) => {
              const active = category === c.id;
              return (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.categoryChip, active && styles.categoryChipActive]}
                  activeOpacity={0.8}
                  onPress={() => handleCategory(c.id)}
                >
                  <Icon
                    name={c.icon as any}
                    size={15}
                    color={active ? '#ffffff' : '#258B3E'}
                    style={{ marginRight: 8 }}
                  />
                  <LocalizedText
                    style={[styles.categoryText, active && styles.categoryTextActive]}
                  >
                    {c.label}
                  </LocalizedText>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {faqLoading ? (
            <ListRowsSkeleton count={4} />
          ) : filteredFaqs.length > 0 ? (
            <View style={styles.faqCard}>
              {filteredFaqs.map((faq, index) => (
                <FaqItem
                  key={faq.id}
                  faq={faq}
                  isOpen={openId === faq.id}
                  isLast={index === filteredFaqs.length - 1}
                  onToggle={() => handleToggle(faq.id)}
                />
              ))}
            </View>
          ) : (
            <View style={styles.emptyWrapper}>
              <View style={styles.emptyIconWrapper}>
                <Icon name="search" size={28} color="#258B3E" />
              </View>
              <LocalizedText style={styles.emptyTitle}>No answers found</LocalizedText>
              <LocalizedText style={styles.emptySubtitle}>
                Try different keywords or contact our support team.
              </LocalizedText>
            </View>
          )}
        </Animated.View>

        {/* Order help */}
        <Animated.View
          style={{
            opacity: orderHelpAnim,
            transform: [
              {
                translateY: orderHelpAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [20, 0],
                }),
              },
            ],
          }}
        >
          <TouchableOpacity
            style={styles.orderHelpCard}
            activeOpacity={0.85}
            onPress={() => navigation.navigate('MyOrdersScreen')}
          >
            <View style={styles.orderHelpIcon}>
              <Icon name="package" size={20} color="#258B3E" />
            </View>
            <View style={{ flex: 1 }}>
              <LocalizedText style={styles.orderHelpTitle}>Issue with an order?</LocalizedText>
              <LocalizedText style={styles.orderHelpSubtitle}>
                Pick the order from My Orders to get help
              </LocalizedText>
            </View>
            <Icon name="chevron-right" size={20} color="#c0c0c0" />
          </TouchableOpacity>

          <View style={styles.infoNote}>
            <Icon name="clock" size={16} color="#258B3E" style={{ marginRight: 10 }} />
            <LocalizedText style={styles.infoNoteText}>
              Our support team is available every day from 9 AM to 9 PM.
            </LocalizedText>
          </View>
        </Animated.View>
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
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },

  // Search
  greetTitle: {
    fontSize: 22,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 14,
  },
  searchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f5f6f8',
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 54,
    marginBottom: 22,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: 'Poppins-Regular',
    color: '#1a1a1a',
  },

  // Contact
  contactRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 28,
  },
  contactCol: {
    flex: 1,
  },
  contactCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    paddingVertical: 18,
    paddingHorizontal: 10,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  contactIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  contactTitle: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  contactSubtitle: {
    fontSize: 11,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    marginTop: 2,
    textAlign: 'center',
  },

  sectionTitle: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 14,
  },

  // Categories
  categoryRow: {
    gap: 10,
    paddingBottom: 16,
    paddingRight: 4,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#EAF5ED',
    borderWidth: 1.5,
    borderColor: '#EAF5ED',
  },
  categoryChipActive: {
    backgroundColor: '#258B3E',
    borderColor: '#258B3E',
  },
  categoryText: {
    fontSize: 13,
    fontFamily: 'Poppins-Medium',
    color: '#258B3E',
  },
  categoryTextActive: {
    color: '#ffffff',
  },

  // FAQ
  faqFallbackNotice: {
    backgroundColor: '#FFF7E6',
    borderRadius: 12,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  faqFallbackText: {
    color: '#8A5A00',
    fontSize: 12,
    fontFamily: 'Poppins-Medium',
    lineHeight: 18,
  },
  faqCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    marginBottom: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  faqDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f0f0f0',
  },
  faqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  faqQuestion: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
    marginRight: 12,
    lineHeight: 21,
  },
  faqQuestionOpen: {
    color: '#258B3E',
  },
  faqBody: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    marginTop: -4,
  },
  faqAnswer: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    lineHeight: 21,
  },

  // Empty
  emptyWrapper: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 30,
    marginBottom: 12,
  },
  emptyIconWrapper: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(85, 204, 112, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
    lineHeight: 20,
  },

  // Order help
  orderHelpCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  orderHelpIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(85, 204, 112, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  orderHelpTitle: {
    fontSize: 14,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  orderHelpSubtitle: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    marginTop: 2,
  },

  // Info note
  infoNote: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(85, 204, 112, 0.08)',
    borderRadius: 14,
    padding: 14,
  },
  infoNoteText: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#4a4a4a',
    lineHeight: 18,
  },
});

export default HelpScreen;