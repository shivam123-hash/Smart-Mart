const mongoose = require('mongoose');

const { Schema } = mongoose;

const notificationPreferencesSchema = new Schema(
  {
    push: { type: Boolean, default: true },
    email: { type: Boolean, default: true },
    sms: { type: Boolean, default: true },
    orderUpdates: { type: Boolean, default: true },
    offers: { type: Boolean, default: true },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, required: true, enum: ['customer', 'delivery'], index: true },
    status: { type: String, required: true, enum: ['active', 'pending', 'suspended'], default: 'active' },
    notificationPrefs: { type: notificationPreferencesSchema, default: () => ({}) },
    refreshTokenFamily: { type: String, default: null, select: false },
    refreshTokenHash: { type: String, default: null, select: false },
    lastLoginAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'users' },
);

userSchema.index({ phone: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true, sparse: true });

userSchema.set('toJSON', {
  transform: (_document, value) => {
    delete value.passwordHash;
    delete value.refreshTokenHash;
    delete value.refreshTokenFamily;
    delete value.__v;
    return value;
  },
});

const otpSchema = new Schema(
  {
    phone: { type: String, required: true, trim: true, index: true },
    otpHash: { type: String, required: true, select: false },
    attempts: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
    verifiedAt: { type: Date, default: null },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'registration_otps' },
);

otpSchema.index({ phone: 1, createdAt: -1 });
otpSchema.index({ createdAt: 1 }, { expireAfterSeconds: 900 });

const deliveryPartnerSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    vendorId: { type: Schema.Types.ObjectId, default: null },
    vehicleType: {
      type: String,
      required: true,
      enum: ['bicycle', 'scooter', 'motorcycle', 'ev_scooter'],
    },
    isAvailable: { type: Boolean, default: false },
    isOnline: { type: Boolean, default: false },
    status: { type: String, required: true, enum: ['active', 'pending', 'suspended'], default: 'pending' },
  },
  { timestamps: true, collection: 'delivery_partners' },
);

function createAuthModels(connection = mongoose) {
  return {
    User: connection.models.User || connection.model('User', userSchema),
    RegistrationOtp:
      connection.models.RegistrationOtp || connection.model('RegistrationOtp', otpSchema),
    DeliveryPartner:
      connection.models.DeliveryPartner ||
      connection.model('DeliveryPartner', deliveryPartnerSchema),
  };
}

module.exports = { createAuthModels };
