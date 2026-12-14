const mongoose = require('mongoose');

const { Schema } = mongoose;
const AISLE_KEYS = [
  'fruits',
  'vegetables',
  'dairy',
  'bakery',
  'beverages',
  'snacks',
  'staples',
  'frozen',
  'electronics',
];
const PRODUCT_UNITS = ['kg', 'g', 'l', 'ml', 'piece', 'pack'];
const geoPointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: coordinates =>
          coordinates.length === 2 &&
          coordinates.every(Number.isFinite) &&
          coordinates[0] >= -180 &&
          coordinates[0] <= 180 &&
          coordinates[1] >= -90 &&
          coordinates[1] <= 90,
        message:
          'location must contain valid [longitude, latitude] coordinates.',
      },
    },
  },
  { _id: false },
);

const vendorSchema = new Schema(
  {
    storeName: { type: String, required: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, default: null },
    logoUrl: { type: String, default: null },
    bannerUrl: { type: String, default: null },
    city: { type: String, default: '' },
    address: {
      city: { type: String, default: '' },
    },
    location: { type: geoPointSchema, required: true },
    isOpen: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'suspended'],
      default: 'pending',
    },
    rating: { type: Number, min: 0, max: 5, default: 0 },
    ratingAvg: { type: Number, min: 0, max: 5 },
    ratingSum: { type: Number, min: 0, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
    serviceRadiusKm: { type: Number, min: 0, default: 5 },
    codEnabled: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'vendors' },
);
vendorSchema.index({ status: 1, rating: -1, storeName: 1 });
vendorSchema.index({ slug: 1 }, { unique: true });

const categorySchema = new Schema(
  {
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', default: null },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    parentId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    aisleKey: { type: String, enum: AISLE_KEYS, required: true },
    imageUrl: { type: String, default: null },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'categories' },
);
categorySchema.index({ vendorId: 1, slug: 1 }, { unique: true });
categorySchema.index({ aisleKey: 1, sortOrder: 1 });

const productSchema = new Schema(
  {
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', required: true },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, default: null },
    images: { type: [String], default: [] },
    brand: { type: String, default: null },
    unit: { type: String, enum: PRODUCT_UNITS, required: true },
    unitValue: { type: Number, required: true, min: 0 },
    sku: { type: String, required: true, trim: true },
    mrp: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'price must be an integer number of paise.',
      },
    },
    discountPct: { type: Number, min: 0, max: 100, default: 0 },
    isActive: { type: Boolean, default: true },
    ratingAvg: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
    searchText: { type: String, default: '' },
  },
  { timestamps: true, collection: 'products' },
);
productSchema.index({ vendorId: 1, categoryId: 1, isActive: 1 });
productSchema.index({ searchText: 'text' });
productSchema.index({ vendorId: 1, slug: 1 }, { unique: true });
productSchema.index({ vendorId: 1, sku: 1 }, { unique: true });

const inventorySchema = new Schema(
  {
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    stock: { type: Number, min: 0, default: 0 },
    reserved: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true, collection: 'inventory' },
);
inventorySchema.index({ productId: 1 }, { unique: true });

const addressSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    label: { type: String, default: 'Home' },
    line1: { type: String, required: true },
    line2: { type: String, default: null },
    city: { type: String, required: true },
    state: { type: String, default: null },
    pincode: { type: String, required: true },
    location: { type: geoPointSchema, required: true },
    phone: { type: String, required: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'addresses' },
);
addressSchema.index({ customerId: 1, isDefault: -1 });

const orderItemSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    image: { type: String, default: null },
    unit: { type: String, default: 'piece' },
    price: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    qty: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    lineTotal: { type: Number, min: 0, validate: Number.isSafeInteger },
    fulfilled: { type: Boolean, default: true },
  },
  { _id: false },
);

const orderCustomerRatingSchema = new Schema(
  {
    store: { type: Number, required: true, min: 1, max: 5 },
    rider: { type: Number, default: null, min: 1, max: 5 },
    comment: { type: String, default: null, maxlength: 500 },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const orderAddressSchema = new Schema(
  {
    label: { type: String, default: 'Home' },
    line1: { type: String, required: true },
    line2: { type: String, default: null },
    city: { type: String, required: true },
    state: { type: String, default: null },
    pincode: { type: String, required: true },
    location: { type: geoPointSchema, required: true },
    phone: { type: String, required: true },
  },
  { _id: false },
);

const orderPricingSchema = new Schema(
  {
    itemsSubtotal: { type: Number, min: 0, default: 0 },
    discount: { type: Number, min: 0, default: 0 },
    deliveryFee: { type: Number, min: 0, default: 0 },
    taxes: { type: Number, min: 0, default: 0 },
    grandTotal: {
      type: Number,
      min: 0,
      required: true,
      validate: Number.isSafeInteger,
    },
  },
  { _id: false },
);

const orderPaymentSchema = new Schema(
  {
    method: {
      type: String,
      enum: ['online', 'cod', 'cash', 'unknown'],
      default: 'unknown',
    },
    status: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'unknown'],
      default: 'unknown',
    },
    provider: { type: String, default: null },
    providerOrderId: { type: String, default: null },
    providerPaymentId: { type: String, default: null },
    amount: { type: Number, min: 0, validate: Number.isSafeInteger },
    currency: { type: String, default: 'INR' },
    paidAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  { _id: false },
);

const orderStatusHistorySchema = new Schema(
  {
    from: { type: String, default: null },
    to: { type: String, required: true },
    byRole: { type: String, default: null },
    reason: { type: String, default: null, maxlength: 500 },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const orderCancellationSchema = new Schema(
  {
    by: { type: String, default: null },
    reason: { type: String, default: null, maxlength: 500 },
    at: { type: Date, default: null },
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    orderNo: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', required: true },
    items: { type: [orderItemSchema], required: true },
    pricing: { type: orderPricingSchema, required: true },
    address: { type: orderAddressSchema, default: null },
    status: { type: String, required: true },
    statusHistory: { type: [orderStatusHistorySchema], default: [] },
    cancellation: { type: orderCancellationSchema, default: null },
    customerRating: { type: orderCustomerRatingSchema, default: null },
    payment: { type: orderPaymentSchema, default: () => ({}) },
    idempotencyKey: { type: String, default: null },
    requestFingerprint: { type: String, default: null },
    deliveryOtpHash: { type: String, default: null, select: false },
    placedAt: { type: Date, default: Date.now },
    deliveredAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'orders' },
);
orderSchema.index({ customerId: 1, placedAt: -1 });
orderSchema.index({ orderNo: 1 }, { unique: true });
orderSchema.index(
  { customerId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);
orderSchema.index({ 'payment.status': 1, 'payment.expiresAt': 1 });

const productReviewSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      validate: Number.isInteger,
    },
    comment: { type: String, default: null, maxlength: 500 },
    authorName: { type: String, required: true, trim: true },
    isHidden: { type: Boolean, default: false },
    editedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'product_reviews' },
);
productReviewSchema.index({ customerId: 1, productId: 1 }, { unique: true });
productReviewSchema.index({ productId: 1, isHidden: 1, createdAt: -1 });

const wishlistItemSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', required: true },
    name: { type: String, required: true, trim: true },
    image: { type: String, default: null },
  },
  { timestamps: true, collection: 'wishlist_items' },
);
wishlistItemSchema.index({ customerId: 1, productId: 1 }, { unique: true });
wishlistItemSchema.index({ customerId: 1, createdAt: -1 });

const cartLineSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    image: { type: String, default: null },
    price: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    qty: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
      validate: Number.isSafeInteger,
    },
  },
  { _id: false },
);

const cartSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', required: true },
    items: { type: [cartLineSchema], default: [] },
    status: {
      type: String,
      enum: ['active', 'parked', 'converted'],
      required: true,
      default: 'active',
    },
    convertedOrderId: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
  },
  { timestamps: true, collection: 'carts' },
);
cartSchema.index(
  { customerId: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
);
cartSchema.index(
  { customerId: 1, vendorId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['active', 'parked'] } },
  },
);
cartSchema.index(
  { updatedAt: 1 },
  {
    expireAfterSeconds: 7 * 24 * 60 * 60,
    partialFilterExpression: { status: { $in: ['parked', 'converted'] } },
  },
);

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true, trim: true, maxlength: 80 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    data: { type: Schema.Types.Mixed, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'notifications' },
);
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 90 * 24 * 60 * 60 },
);

function createHomeModels(connection = mongoose) {
  return {
    Vendor:
      connection.models.Vendor || connection.model('Vendor', vendorSchema),
    Category:
      connection.models.Category ||
      connection.model('Category', categorySchema),
    Product:
      connection.models.Product || connection.model('Product', productSchema),
    Inventory:
      connection.models.Inventory ||
      connection.model('Inventory', inventorySchema),
    Address:
      connection.models.Address || connection.model('Address', addressSchema),
    Order: connection.models.Order || connection.model('Order', orderSchema),
    ProductReview:
      connection.models.ProductReview ||
      connection.model('ProductReview', productReviewSchema),
    WishlistItem:
      connection.models.WishlistItem ||
      connection.model('WishlistItem', wishlistItemSchema),
    Cart: connection.models.Cart || connection.model('Cart', cartSchema),
    Notification:
      connection.models.Notification ||
      connection.model('Notification', notificationSchema),
  };
}

module.exports = { createHomeModels };
