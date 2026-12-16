import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { Animated, Dimensions, Image, KeyboardAvoidingView, Modal, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { ListRowsSkeleton } from '../../../shared/components/ShimmerSkeleton';
import { useAuth } from '../../auth/context/AuthContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import {
  mapReviewRow,
  MyProductReviewState,
  productDetailApi,
  ProductReview,
} from '../services/productDetailApi';

const { width } = Dimensions.get('window');

const ReviewCard = ({
  review,
  entrance,
  onPhotoPress,
}: {
  review: ProductReview;
  entrance: Animated.Value;
  onPhotoPress: (image: string) => void;
}) => (
  <Animated.View
    style={[
      styles.reviewCard,
      {
        opacity: entrance,
        transform: [
          {
            translateY: entrance.interpolate({
              inputRange: [0, 1],
              outputRange: [22, 0],
            }),
          },
          {
            scale: entrance.interpolate({
              inputRange: [0, 1],
              outputRange: [0.98, 1],
            }),
          },
        ],
      },
    ]}
  >
    <View style={styles.reviewHeader}>
      <View style={styles.reviewerInfo}>
        <View style={styles.avatar}>
          <LocalizedText style={styles.avatarText}>{review.name.charAt(0)}</LocalizedText>
        </View>
        <View>
          <LocalizedText style={styles.reviewerName}>{review.name}</LocalizedText>
          <LocalizedText style={styles.reviewDate}>{review.date}</LocalizedText>
        </View>
      </View>
      <View style={styles.ratingPill}>
        <Icon name="star" size={13} color="#f3a72f" />
        <LocalizedText style={styles.ratingText}>{review.rating}.0</LocalizedText>
      </View>
    </View>

    <View style={styles.reviewStars}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Icon
          key={star}
          name="star"
          size={15}
          color={star <= review.rating ? '#f3a72f' : '#dfe4e1'}
          style={styles.star}
        />
      ))}
    </View>

    <LocalizedText style={styles.reviewText}>{review.text}</LocalizedText>

    {review.images.length > 0 && (
      <View style={styles.photosSection}>
        <LocalizedText style={styles.photosLabel}>Customer photos</LocalizedText>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.photosList}
        >
          {review.images.map((image, index) => (
            <TouchableOpacity
              key={`${review.id}-photo-${index}`}
              onPress={() => onPhotoPress(image)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Open customer photo ${index + 1} from ${review.name}`}
            >
              <Image source={{ uri: image }} style={styles.reviewPhoto} />
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    )}
  </Animated.View>
);

const ReviewsScreen = ({ navigation, route }: any) => {
  const insets = useSafeAreaInsets();
  const { isAuthenticated } = useAuth();
  const { showToast } = useFeedback();
  const product = route?.params?.item ?? {};
  const productName = product.name ?? 'Product';
  const reviewType = route?.params?.reviewType === 'store' ? 'store' : 'product';
  const preloadedReviews: ProductReview[] | null =
    reviewType === 'store' && Array.isArray(product?.reviews) ? product.reviews : null;
  const [productReviews, setProductReviews] = useState<ProductReview[]>(preloadedReviews ?? []);
  const [reviewSummary, setReviewSummary] = useState<{
    average: number;
    count: number;
  } | null>(product.summary ?? null);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [isLoadingReviews, setIsLoadingReviews] = useState(!preloadedReviews);
  const [refreshing, setRefreshing] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [myReviewState, setMyReviewState] = useState<MyProductReviewState | null>(null);
  const [showWriteModal, setShowWriteModal] = useState(false);
  const [draftRating, setDraftRating] = useState(5);
  const [draftComment, setDraftComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const headerEntrance = useRef(new Animated.Value(0)).current;
  const summaryEntrance = useRef(new Animated.Value(0)).current;
  const reviewEntrances = useRef(
    productReviews.map(() => new Animated.Value(0)),
  ).current;
  const photoScale = useRef(new Animated.Value(0.88)).current;
  const preloadedReviewsRef = useRef(product?.reviews);
  preloadedReviewsRef.current = product?.reviews;

  useEffect(() => {
    if (!product?.id) {
      setReviewsError('This review page is missing a product or store identifier.');
      setIsLoadingReviews(false);
      return;
    }
    const cachedStoreReviews = preloadedReviewsRef.current;
    if (retryCount === 0 && reviewType === 'store' && Array.isArray(cachedStoreReviews)) {
      setProductReviews(cachedStoreReviews);
      setReviewSummary(product.summary ?? null);
      setIsLoadingReviews(false);
      setRefreshing(false);
      return;
    }
    let active = true;
    setProductReviews([]);
    setReviewSummary(product.summary ?? null);
    setReviewsError(null);
    setIsLoadingReviews(true);
    const request =
      reviewType === 'store'
        ? productDetailApi.getStoreReviews(product.id, 50)
        : productDetailApi.getProductReviews(product.id, 50);
    if (reviewType === 'product' && isAuthenticated) {
      productDetailApi
        .getMyReview(product.id)
        .then((mine) => {
          if (active) setMyReviewState(mine);
        })
        .catch(() => {
          if (active) setMyReviewState(null);
        });
    } else {
      setMyReviewState(null);
    }
    request
      .then((page) => {
        if (!active) {
          return;
        }
        setProductReviews(page.data.map(mapReviewRow));
        setReviewSummary(page.summary);
      })
      .catch((err) => {
        console.warn(`[ReviewsScreen] GET ${reviewType} reviews failed ->`, err);
        if (active) {
          setReviewsError(getApiErrorMessage(err, 'Could not load reviews.'));
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingReviews(false);
          setRefreshing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [product?.id, product?.summary, reviewType, retryCount, isAuthenticated]);

  const openWriteReviewModal = () => {
    setDraftRating(myReviewState?.review?.rating || 5);
    setDraftComment(myReviewState?.review?.comment || '');
    setShowWriteModal(true);
  };

  const handleSubmitReview = async () => {
    if (!product?.id || submittingReview) return;
    setSubmittingReview(true);
    try {
      const commentValue = draftComment.trim();
      const payload = {
        rating: draftRating,
        ...(commentValue ? { comment: commentValue } : {}),
      };
      if (myReviewState?.review) {
        await productDetailApi.updateMyReview(product.id, {
          rating: draftRating,
          comment: commentValue || null,
        });
        showToast('Your review was updated.', 'success');
      } else {
        await productDetailApi.createReview(product.id, payload);
        showToast('Thanks for sharing your review!', 'success');
      }
      setShowWriteModal(false);
      setRetryCount((c) => c + 1);
    } catch (error) {
      showToast(getApiErrorMessage(error, 'Could not save your review.'), 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  useEffect(() => {
    const entrance = Animated.stagger(75, [
      Animated.timing(headerEntrance, {
        toValue: 1,
        duration: 320,
        useNativeDriver: true,
      }),
      Animated.timing(summaryEntrance, {
        toValue: 1,
        duration: 360,
        useNativeDriver: true,
      }),
      ...reviewEntrances.map((animation) =>
        Animated.timing(animation, {
          toValue: 1,
          duration: 320,
          useNativeDriver: true,
        }),
      ),
    ]);

    const startEntrance = () => entrance.start();
    if (Platform.OS === 'android') {
      const unsubscribe = navigation.addListener('transitionEnd', (event: any) => {
        if (!event.data.closing) {
          startEntrance();
        }
      });
      return () => {
        unsubscribe();
        entrance.stop();
      };
    }

    startEntrance();
    return () => entrance.stop();
  }, [headerEntrance, summaryEntrance, reviewEntrances, navigation]);

  useEffect(() => {
    if (!selectedPhoto) {
      photoScale.setValue(0.88);
      return;
    }

    const animation = Animated.spring(photoScale, {
      toValue: 1,
      friction: 7,
      tension: 55,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [selectedPhoto, photoScale]);

  const reviewCount = reviewSummary?.count ?? productReviews.length;
  const averageRating =
    reviewSummary && reviewSummary.count > 0
      ? reviewSummary.average
      : productReviews.length > 0
      ? productReviews.reduce((total, review) => total + review.rating, 0) /
        productReviews.length
      : 0;

  const entranceStyle = (animation: Animated.Value) => ({
    opacity: animation,
    transform: [
      {
        translateY: animation.interpolate({
          inputRange: [0, 1],
          outputRange: [16, 0],
        }),
      },
    ],
  });

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />

      <Animated.View style={[styles.header, entranceStyle(headerEntrance)]}>
        <BackButton onPress={() => navigation.goBack()} />
        <LocalizedText style={styles.headerTitle}>Reviews</LocalizedText>
        <View style={styles.headerSpacer} />
      </Animated.View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              setRetryCount((c) => c + 1);
            }}
            colors={['#258B3E']}
            tintColor="#258B3E"
          />
        }
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        <Animated.View style={[styles.summaryCard, entranceStyle(summaryEntrance)]}>
          <LocalizedText style={styles.productName} numberOfLines={1}>
            {productName}
          </LocalizedText>
          <View style={styles.summaryRow}>
            <View style={styles.averageBlock}>
              <LocalizedText style={styles.averageRating}>{averageRating.toFixed(1)}</LocalizedText>
              <View style={styles.summaryStars}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Icon key={star} name="star" size={15} color="#f3a72f" />
                ))}
              </View>
              <LocalizedText style={styles.reviewCount}>
                Based on {reviewCount} reviews
              </LocalizedText>
            </View>
            <View style={styles.ratingBreakdown}>
              {[5, 4, 3, 2, 1].map((rating) => {
                const count = productReviews.filter(
                  (review) => review.rating === rating,
                ).length;
                return (
                  <View key={rating} style={styles.ratingRow}>
                    <LocalizedText style={styles.ratingRowLabel}>{rating}</LocalizedText>
                    <Icon name="star" size={11} color="#f3a72f" />
                    <View style={styles.ratingTrack}>
                      <View
                        style={[
                          styles.ratingFill,
                          {
                            width:
                              productReviews.length > 0
                                ? `${(count / productReviews.length) * 100}%`
                                : '0%',
                          },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        </Animated.View>

        <View style={styles.listHeaderRow}>
          <LocalizedText style={styles.listTitle}>Customer reviews</LocalizedText>
          {reviewType === 'product' &&
          (myReviewState?.canReview || myReviewState?.review) ? (
            <TouchableOpacity
              style={styles.writeReviewBtn}
              onPress={openWriteReviewModal}
              activeOpacity={0.85}
            >
              <Icon
                name={myReviewState.review ? 'edit-2' : 'star'}
                size={13}
                color="#258B3E"
              />
              <LocalizedText style={styles.writeReviewText}>
                {myReviewState.review ? 'Edit review' : 'Write review'}
              </LocalizedText>
            </TouchableOpacity>
          ) : null}
        </View>
        {reviewsError ? (
          <View style={styles.loadErrorCard} accessibilityLiveRegion="polite">
            <View style={styles.loadErrorIcon}>
              <Icon name="alert-circle" size={22} color="#D64545" />
            </View>
            <LocalizedText style={styles.loadErrorTitle}>Unable to load reviews</LocalizedText>
            <LocalizedText style={styles.loadErrorText}>{reviewsError}</LocalizedText>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => setRetryCount((count) => count + 1)}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Icon name="refresh-cw" size={14} color="#ffffff" />
              <LocalizedText style={styles.retryButtonText}>Try again</LocalizedText>
            </TouchableOpacity>
          </View>
        ) : isLoadingReviews ? (
          <ListRowsSkeleton count={4} />
        ) : productReviews.length === 0 ? (
          <LocalizedText style={styles.emptyReviewsText}>No customer reviews yet.</LocalizedText>
        ) : (
          productReviews.map((review, index) => (
            <ReviewCard
              key={review.id}
              review={review}
              entrance={reviewEntrances[index] ?? summaryEntrance}
              onPhotoPress={setSelectedPhoto}
            />
          ))
        )}
      </ScrollView>

      <Modal
        visible={selectedPhoto !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedPhoto(null)}
      >
        <View style={styles.photoModal}>
          <TouchableOpacity
            style={styles.photoCloseButton}
            onPress={() => setSelectedPhoto(null)}
            accessibilityRole="button"
            accessibilityLabel="Close photo"
          >
            <Icon name="x" size={24} color="#ffffff" />
          </TouchableOpacity>
          {selectedPhoto && (
            <Animated.Image
              source={{ uri: selectedPhoto }}
              resizeMode="contain"
              style={[
                styles.fullPhoto,
                { transform: [{ scale: photoScale }] },
              ]}
            />
          )}
        </View>
      </Modal>

      <Modal
        visible={showWriteModal}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowWriteModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.writeModalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.writeModalCard}>
            <LocalizedText style={styles.writeModalTitle}>
              {myReviewState?.review ? 'Edit your review' : 'Rate this product'}
            </LocalizedText>
            <View style={styles.writeStarsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => setDraftRating(star)}
                  style={{ padding: 6 }}
                >
                  <Icon
                    name="star"
                    size={28}
                    color={star <= draftRating ? '#f3a72f' : '#dfe4e1'}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <LocalizedTextInput
              style={styles.writeCommentInput}
              multiline
              numberOfLines={4}
              maxLength={500}
              placeholder="Share what you liked or didn't like (optional)"
              placeholderTextColor="#9ca3af"
              value={draftComment}
              onChangeText={setDraftComment}
            />
            <View style={styles.writeModalActions}>
              <TouchableOpacity
                style={styles.writeCancelBtn}
                onPress={() => setShowWriteModal(false)}
              >
                <LocalizedText style={styles.writeCancelText}>Cancel</LocalizedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.writeSubmitBtn}
                disabled={submittingReview}
                onPress={handleSubmitReview}
              >
                <LocalizedText style={styles.writeSubmitText}>
                  {submittingReview ? 'Saving...' : 'Submit'}
                </LocalizedText>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  header: {
    height: 56,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ffffff',
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  headerSpacer: {
    width: 40,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 18,
  },
  summaryCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 18,
    marginBottom: 24,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  productName: {
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
    marginBottom: 16,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  averageBlock: {
    width: '42%',
    alignItems: 'center',
  },
  averageRating: {
    fontSize: 38,
    lineHeight: 45,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  summaryStars: {
    flexDirection: 'row',
    gap: 2,
    marginTop: 2,
  },
  reviewCount: {
    marginTop: 6,
    fontSize: 10,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
  },
  ratingBreakdown: {
    flex: 1,
    gap: 5,
    paddingLeft: 8,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingRowLabel: {
    width: 10,
    fontSize: 10,
    fontFamily: 'Poppins-Medium',
    color: '#4a4a4a',
  },
  ratingTrack: {
    flex: 1,
    height: 6,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#edf0ed',
    marginLeft: 4,
  },
  ratingFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: '#258B3E',
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  listTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  writeReviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: '#e8f6ec',
  },
  writeReviewText: {
    fontSize: 12,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
  },
  writeModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  writeModalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 20,
  },
  writeModalTitle: {
    fontSize: 17,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  writeStarsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginVertical: 14,
  },
  writeCommentInput: {
    borderWidth: 1,
    borderColor: '#dfe4e1',
    borderRadius: 12,
    padding: 12,
    minHeight: 88,
    textAlignVertical: 'top',
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#1a1a1a',
  },
  writeModalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  writeCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dfe4e1',
    alignItems: 'center',
  },
  writeCancelText: {
    color: '#4a4a4a',
    fontFamily: 'Poppins-SemiBold',
  },
  writeSubmitBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#258B3E',
    alignItems: 'center',
  },
  writeSubmitText: {
    color: '#ffffff',
    fontFamily: 'Poppins-Bold',
  },
  loadErrorCard: {
    alignItems: 'center',
    padding: 22,
    borderRadius: 20,
    backgroundColor: '#FFFDFD',
    borderWidth: 1,
    borderColor: '#F3D8D8',
  },
  loadErrorIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  loadErrorTitle: {
    color: '#1a1a1a',
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    marginBottom: 4,
  },
  loadErrorText: {
    color: '#68756b',
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    fontFamily: 'Poppins-Regular',
  },
  retryButton: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#258B3E',
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Poppins-Bold',
  },
  emptyReviewsText: {
    color: '#68756b',
    fontSize: 13,
    paddingVertical: 16,
    fontFamily: 'Poppins-Regular',
  },
  reviewCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reviewerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#e8f6ec',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  avatarText: {
    fontSize: 17,
    fontFamily: 'Poppins-Bold',
    color: '#258B3E',
  },
  reviewerName: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  reviewDate: {
    marginTop: 2,
    fontSize: 11,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 12,
    backgroundColor: '#fff7e8',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  ratingText: {
    fontSize: 11,
    fontFamily: 'Poppins-SemiBold',
    color: '#66440d',
  },
  reviewStars: {
    flexDirection: 'row',
    marginTop: 12,
    marginBottom: 8,
  },
  star: {
    marginRight: 3,
  },
  reviewText: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#4a4a4a',
    lineHeight: 20,
  },
  photosSection: {
    marginTop: 14,
  },
  photosLabel: {
    fontSize: 11,
    fontFamily: 'Poppins-Medium',
    color: '#7a7a7a',
    marginBottom: 8,
  },
  photosList: {
    gap: 9,
  },
  reviewPhoto: {
    width: 96,
    height: 92,
    borderRadius: 12,
    backgroundColor: '#edf0ed',
  },
  photoModal: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoCloseButton: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 58 : 28,
    right: 20,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  fullPhoto: {
    width: width,
    height: '78%',
  },
});

export default ReviewsScreen;
