# Smart-Mart Customer & Delivery Boy Frontend Audit

**Scope:** Read-only audit of `Smart-Mart/src` (Customer & Delivery Partner sections) cross-referenced against the `Tokri` backend API (`Tokri/apps/api`).  
**Note:** No application source files were modified; this document records findings for review before making changes.

---

## High-Priority / Critical Issues Summary

1. **Delivery KYC document upload sends `publicUrl` instead of `url` (`400 Bad Request`):**  
   `deliveryApi.ts` (`L392–399`) sends `{ kind, publicUrl }` to `POST /delivery/profile/kyc/document/attach`, whereas the backend (`AttachKycDocumentDto`) expects `{ kind, url }` and rejects unknown fields with `400`.
2. **Delivery KYC back photos are never uploaded & upload errors are silently ignored:**  
   `DeliveryVehicleDocumentsScreen.tsx` (`L115–129`, `L191–236`) validates that both front and back photos are picked, but only uploads `photos.front` (never `photos.back`) and swallows upload errors silently.
3. **Delivery Wallet & Ledger field mismatches:**  
   - `GET /delivery/wallet`: `deliveryApi.ts` (`L125–134`) types `totalEarnedPaise`, `totalTopupsPaise`, `totalFeesPaidPaise`, `lowBalanceThresholdPaise`, whereas the backend returns `lifetimeEarnedPaise`, `lifetimeToppedUpPaise`, `lifetimeSpentPaise`, `warnThresholdPaise`, `totalDelivered`.
   - `GET /delivery/wallet/transactions`: `deliveryApi.ts` (`L136–144`) and `PayoutHistoryScreen.tsx` (`L40`) read `tx.kind`, whereas the backend returns `tx.type`.
4. **Opening active order from the `Deliveries` tab enters "Demo preview mode":**  
   `DeliveryNavigation.tsx` (`L937–950`, `L1080`) omits `backendOrderId`, `rawStatus`, `customerPhone`, and `items` when navigating from `DeliveriesScreen`, causing `DeliveryOrderDetailsScreen` to skip live API calls and the OTP delivery modal.
5. **Delivery KYC gate bypass on API failure:**  
   `DeliveryNavigation.tsx` (`L270–272`) computes `isKycVerified = !isDelivery || !kyc || kycStatusLower === 'verified'`. If `getKyc()` fails (`kyc === null`), the rider bypasses the KYC gate.
6. **`ShopDetailsScreen.tsx` is 100% hardcoded mock data:**  
   Displays hardcoded `'Green Valley Organic Mart'`, `'Fortune Soyabean Refined Oil ₹10'`, hardcoded `'2'` cart badge, and `App.tsx` (`L145`) passes no `shop` params when opening it.
7. **Fake reviews, fake `Lorem ipsum` descriptions, & fake `'10% OFF'` badges in Product Details:**  
   `SharedTransitionOverlay.tsx` (`L22–27`, `L408`, `L447–454`, `L834–836`, `L853`, `L917–935`), `ProductDetailsScreen.tsx` (`L22–34`, `L115`, `L409`, `L427`), and `ReviewsScreen.tsx` (`L102–127`) fall back to fake hardcoded reviews, `Lorem ipsum`, and `'10% OFF'` when a product has 0 reviews or 0% discount.
8. **`ReviewsScreen.tsx` can crash when API returns more reviews than initial state:**  
   `reviewEntrances` (`L108–110`) is sized to initial `productReviews.length`; accessing `reviewEntrances[index]` (`L275`) for additional API reviews is `undefined`.

---

## Part A: Customer Frontend Findings

### 1. Remaining Hardcoded Dummy / Mock Data & Fake Fallbacks
- **`src/features/catalog/screens/ShopDetailsScreen.tsx` (`L10–27`, `L32–36`, `L121`, `L146`, `L167`, `L184–257`) & `App.tsx` (`L145`)**:
  - Never fetches store details, store products, or store reviews from the backend.
  - Hardcoded `SHOP_PRODUCTS` (`₹10` / `₹15` oils with Flaticon icons), `'Delaware · 1.2 km away'`, `'Open · Closes at 10:00 PM'`, and hardcoded cart count `'2'` (`L121`) instead of `useCart().itemCount`.
  - `App.tsx` (`L145`) navigates to `ShopDetailsScreen` without passing any `shop` params.
- **`src/shared/components/sharedTransition/SharedTransitionOverlay.tsx`**:
  - `L22–25`, `L140`: Hardcoded `SIMILAR_PRODUCTS` (`Fortune Soyabean Refined Oil ₹10`, `Fortune Rice Bran Refined Oil ₹15`) used as initial/fallback state.
  - `L26–27`, `L853`: Hardcoded `Lorem ipsum dolor sit amet...` fallback description.
  - `L408`, `L447–454`: When a product has 0 real reviews, `apiReviews` remains `null` and it displays fake reviews from `productReviews.ts`.
  - `L36–110`: Hardcoded Flaticon icon gallery (`getProductGallery`) if `resolvedGallery` is empty.
  - `L834–836`: Hardcoded `'10% OFF'` badge when `discountPct` is `0`/falsy.
  - `L917`, `L925`, `L935`: Hardcoded `'Green Valley Organic Mart'` and `4.8` rating fallback.
- **`src/features/catalog/screens/ProductDetailsScreen.tsx` (`L22–34`, `L60`, `L115`, `L201–204`, `L409`, `L427`)**:
  - Same hardcoded `SIMILAR_PRODUCTS`, fake `getProductReviews` fallback on 0-review products, `'10% OFF'` fallback, `Lorem ipsum` fallback, and `'Green Valley Organic Mart'` fallback.
- **`src/features/catalog/screens/ReviewsScreen.tsx` (`L102–104`, `L125–127`)**:
  - Initializes with fake `getProductReviews(product)` and only overwrites if `page.data.length > 0`, showing fake reviews for products with 0 real reviews.
- **`src/features/home/screens/HomeScreen.tsx`**:
  - `L37–68`: 5 hardcoded promotional `OFFERS` banners.
  - `L206–212`: `bestDealsList` and `nearbyList` both render `mapped.slice(0, 6)` (identical 6 items).
- **`src/features/catalog/screens/SearchAndFilterScreen.tsx` (`L18–22`)**:
  - Hardcoded `RECENT_SEARCHES` and `POPULAR_SEARCHES`.
  - Leftover USD-scale `PRICE_RANGES` with `₹` (`'Under ₹5'`, `'₹5 - ₹10'`, `'₹10 - ₹20'`, `'Above ₹20'`).
  - `FILTER_CATEGORIES` (`'Meat'`, `'Household'`, `'Instant'`) does not match backend `aisleKey`s (`vegetables`, `bakery`, `frozen`, `electronics` missing).
- **`src/features/cart/screens/CartScreen.tsx` (`L22–25`, `L175`, `L188–226`)**:
  - Hardcoded `CART_OFFERS` (`SAVE10` above `₹30`, `FRESH15` above `₹40` — USD-scale thresholds) and `2.5` delivery fee fallback (`L175`).
- **`src/features/account/screens/ProfileScreen.tsx` (`L76`)**:
  - `const cartCount = 2;` is hardcoded instead of using `useCart().itemCount`.
- **`src/features/orders/services/ordersApi.ts` (`L176`)**:
  - `mapOrderSummaryToCard` always sets `image: FALLBACK_ORDER_IMAGE` (Flaticon icon) instead of using `summary.preview`.
- **`src/features/account/screens/AddressScreen.tsx` (`L381–383`, `L625–646`) & `AddEditAddressScreen.tsx` (`L35–38`)**:
  - `AddressScreen` "Use Current Location" modal stays at `'Detecting precise location...'` forever and `'Confirm & Continue'` does nothing (`// You can update selected address here`).
  - `AddEditAddressScreen` defaults to hardcoded Bengaluru coords `{ lat: 12.9302, lng: 77.6201 }`.

### 2. Dead Navigation Targets & Non-Functional Buttons
- **`HomeScreen.tsx` (`L486`)**: Tapping any offer banner navigates to `ProductListScreen` with `{ title }` only (no `products` or `aisleKey`), resulting in `'No products found'`.
- **`ProfileScreen.tsx` (`L238–245`)**: `'Switch to delivery'` unconditionally resets the root navigator to `DeliveryNavigation` for any customer user without checking role or switching accounts.
- **`TrackOrderScreen.tsx` (`L393–416`)**: `'Need Help? / Contact support regarding this order'` has a `chevron-right` icon but is a non-interactive `<Animated.View>` with no `onPress`.
- **`SearchAndFilterScreen.tsx` (`L282`)**: `'Clear'` button next to Recent Searches has no `onPress` handler.
- **`SharedTransitionOverlay.tsx` (`L1031`)**: Heart `<TouchableOpacity>` on Similar Products cards has no `onPress` handler.

### 3. UI / UX Bugs & State Lifecycle Issues
- **`HomeScreen.tsx` (`L181–315`)**: No `focus` listener to refresh address or `Order Again` when returning from `AddressScreen` or after placing an order.
- **`AddressScreen.tsx` (`L239–247`)**: `handleSetDefault` only updates local state and never calls `addressApi.updateAddress(id, { isDefault: true })` (only `'Confirm Location'` persists it).
- **`ReviewsScreen.tsx` (`L108–110`, `L275`)**: `reviewEntrances` length is fixed on mount; extra reviews from API cause `entrance.interpolate(...)` crash.
- **`TrackOrderScreen.tsx` (`L43–65`, `L99–100`)**: Cancelled/rejected orders fall back to `activeIdx = 0` (`Order Placed` pulsing dot), and `etaText` falls back to `'Arriving in 25-30 mins'` even when delivered or cancelled.
- **Inline `new Animated.Value(...)` in render**: `MyOrdersScreen.tsx` (`L83`, `L328`), `AddressScreen.tsx` (`L413–418`), and `ProductListScreen.tsx` (`L62–64`, `L82`) create animated values inline or from empty initial arrays.
- **Android `KeyboardAvoidingView` inconsistency**: `LiveChatScreen.tsx` (`L409`), `EditProfileScreen.tsx` (`L254`), and `AddEditAddressScreen.tsx` (`L188`) pass `behavior={Platform.OS === 'ios' ? 'padding' : undefined}` instead of `'height'` on Android.

### 4. Payload / Behavior Mismatches
- **`OrderDetailsScreen.tsx` (`L480`) → `LiveChatScreen.tsx` (`L165–170`, `L323–327`)**: `LiveChatScreen` ignores `route.params.orderId` and calls `supportApi.createTicket` without `orderId`.
- **`SearchAndFilterScreen.tsx` (`L35–51`, `L80–119`)**: Fetches only the first 30 products once on mount and filters client-side instead of calling backend search/filter.

### 5. Orphaned Files & ESLint Errors
- **Orphaned / unused files**: `PaymentMethodsScreen.tsx`, `AddPaymentMethodScreen.tsx`, `paymentApi.ts`, `paymentApi.test.ts`, `PhotoPickerSheet.tsx`, `CurrentLocationSheet.tsx`, `DeleteConfirmSheet.tsx`.
- **ESLint**: `npx eslint src --ext .ts,.tsx --quiet` reports 36 errors across customer/shared files (unused vars in `SettingsScreen.tsx`, `ProductDetailsScreen.tsx`, `SearchAndFilterScreen.tsx`, `CustomButton.tsx`, `SharedTransitionOverlay.tsx`, plus `react-hooks/exhaustive-deps` warnings/errors). `npx tsc --noEmit` passes with 0 errors.

---

## Part B: Delivery Boy Frontend Findings

### 1. Hardcoded Dummy / Mock Data & Placeholder Content
- **`src/features/delivery/screens/DeliveryOrderDetailsScreen.tsx` (`L13–26`, `L60–65`, `L533–535`, `L543`, `L552`, `L558–561`, `L583–597`)**:
  - `ORDER_ITEMS` is hardcoded (`Fresh grocery order`, `6 items · 2 bags`) and `L584` hardcodes `6 ITEMS`. Even though `DeliveryNavigation.tsx` (`L756`) passes `items: activeOrder.items`, `DeliveryOrderDetailsScreen` ignores it.
  - `CUSTOMER_PHONE = '+12025550147'` (`L65`) and fallback `'+1 (202) 555-0147'` (`L534`) are hardcoded US numbers.
  - `L560` hardcodes `'Leave the order at the front door.'`.
- **`src/features/delivery/screens/PayoutHistoryScreen.tsx` (`L160–179`)**:
  - Hardcoded `Processing · Friday, Oct 18` (`L167`) and `Primary bank account` / `Checking account •••• 4821` (`L175–176`).
- **`src/app/navigation/DeliveryNavigation.tsx` (`DeliveryProfileScreen`, `L1271–1275`)**:
  - Displays static `'Delivery partner'` and `'Manage your delivery account'` instead of the rider's actual name, phone, and rating.
- **`src/features/delivery/screens/DeliveryVehicleDocumentsScreen.tsx` (`L142–143`, `L570–618`)**:
  - Document preview modal always shows a green checkmark and `'VERIFIED'` stamp regardless of `kyc?.status`, and never renders `frontUri` / `backUri` images.

### 2. Flow Bugs
- **Opening active order from `Deliveries` tab triggers Demo Mode (`DeliveryNavigation.tsx` `L937–950`, `L1080`)**:
  - Missing `backendOrderId`, `rawStatus`, `customerPhone`, and `items` on the mapped `DeliveryOrder`, so advancing stages skips live API calls and OTP verification.
- **KYC Gate Bypass (`DeliveryNavigation.tsx` `L270–272`)**:
  - `!kyc` evaluates to `true` if `getKyc()` fails, allowing unverified riders past the frontend KYC check.
- **No live offer polling & `recordLocation` never called (`DeliveryNavigation.tsx` `L207–238`, `L256–268`, `L299–302`; `deliveryApi.ts` `L322–324`)**:
  - Offers are not polled while online (45s expiry window) and `deliveryApi.recordLocation(lat, lng)` is never called during `out_for_delivery`.
  - `handleRejectOffer` (`L256–268`) does not apply `filterOffersWithinRadius(..., OFFER_RADIUS_KM)`.
- **Missing "Fail Delivery" & OTP lock UI (`DeliveryOrderDetailsScreen.tsx` `L190–241`)**:
  - `deliveryApi.failOrder` is unused in the UI, and `activeOrder.otp.locked` / `attemptsRemaining` are not surfaced.
- **KYC Back Photo Never Uploaded, Silent Failures, & `updateVehicle` Unused (`DeliveryVehicleDocumentsScreen.tsx` `L115–129`, `L191–240`)**:
  - `photos.back` is never uploaded to `uploadKycFile` / `attachKycDocument`.
  - `tryUploadPhoto` swallows all errors silently.
  - `savedDraftDocs` resets on mount, blocking rejected riders from resubmitting without re-entering everything.
  - `deliveryApi.updateVehicle` is unused.
- **No Wallet Top-Up Flow (`EarningsScreen.tsx` `L324`, `deliveryApi.ts`)**:
  - Displays `'Low balance · Top up required'` but has no top-up API or UI.
- **`EarningsScreen.tsx` 14d / 30d Chart Bug (`L68–74`, `L258–259`, `L280`, `L559`)**:
  - `weeklyBars` slices `byDay.slice(-7)` even for `14d` and `30d` periods, and caps bar height at ₹80 (`Math.min(80, Math.round(d.payoutPaise / 100))`).
- **"Switch to customer" (`DeliveryNavigation.tsx` `L1291–1312`)**:
  - Resets to `MainNavigation` while still authenticated with a `delivery` role token.

### 3. UI / UX Bugs
- **No loading, error, or pull-to-refresh (`RefreshControl`) states** in `DeliveryNavigation.tsx`, `EarningsScreen.tsx`, `PayoutHistoryScreen.tsx`, and `DeliveryVehicleDocumentsScreen.tsx`.
- **`DeliveriesScreen` heading (`DeliveryNavigation.tsx` `L979–981`, `L1058`)**: Labels full all-time history as `'Today’s orders'` when `filter === 'All'` and falls back `todayDeliveries` to `orders.length`.
- **Modals missing `onRequestClose`**: `DeliveryOrderDetailsScreen.tsx` (`L659`), `DeliveryVehicleDocumentsScreen.tsx` (`L623`), `EarningsScreen.tsx` (`L383`).
- **`PayoutHistoryScreen.tsx` (`L52`, `L193–198`)**: `payoutAnims` has 10 entries for up to 20 fetched transactions, and has no empty state.
- **OTP modal copy vs `maxLength`**: Copy says `'4-digit delivery OTP'` (`L670`), while input allows `maxLength={6}` (`L686`).
- **Missing bottom safe-area inset** on `DeliveryOrderDetailsScreen.tsx` (`L268`, `L732`).

### 4. Frontend-to-Backend Payload / Field Mismatches
- **`POST /delivery/profile/kyc/document/attach`**: `deliveryApi.ts` (`L392–399`) sends `{ kind, publicUrl }`, but `Tokri` (`AttachKycDocumentDto`) requires `{ kind, url }`.
- **`GET /delivery/wallet`**: `deliveryApi.ts` (`L125–134`) expects `totalEarnedPaise`, `totalTopupsPaise`, `totalFeesPaidPaise`, `lowBalanceThresholdPaise`, but `Tokri` returns `lifetimeEarnedPaise`, `lifetimeToppedUpPaise`, `lifetimeSpentPaise`, `warnThresholdPaise`, `totalDelivered`.
- **`GET /delivery/wallet/transactions`**: `deliveryApi.ts` (`L136–144`) and `PayoutHistoryScreen.tsx` (`L40`) read `tx.kind`, but `Tokri` returns `tx.type`.
