const argon2 = require('argon2');
const jwt = require('jsonwebtoken');
const { createHash, randomInt, randomUUID, timingSafeEqual } = require('node:crypto');
const { Types } = require('mongoose');

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 3;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const REGISTRATION_TOKEN_TTL = '10m';
const REGISTRATION_TOKEN_TTL_SECONDS = 600;
const COMMON_PASSWORDS = new Set([
  '123456',
  '123456789',
  'qwerty',
  'password',
  '12345678',
  '12345',
  '1234567',
  '111111',
  '1234567890',
  '123123',
  'abc123',
  '1q2w3e4r',
  'password1',
  'qwerty123',
  'letmein',
  'welcome',
  'monkey',
  'dragon',
  'iloveyou',
  '000000',
]);

class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function signJwt(payload, secret, expiresIn) {
  return new Promise((resolve, reject) => {
    jwt.sign(payload, secret, { expiresIn }, (error, token) => {
      if (error) reject(error);
      else resolve(token);
    });
  });
}

function verifyJwt(token, secret) {
  return new Promise((resolve, reject) => {
    jwt.verify(token, secret, (error, payload) => {
      if (error) reject(error);
      else resolve(payload);
    });
  });
}

function normalizeEmail(email) {
  return email?.trim().toLowerCase();
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new AuthError(400, 'Password must be between 8 and 128 characters.');
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    throw new AuthError(400, 'Choose a password that is not one of the most common passwords.');
  }
}

function validateName(name) {
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
    throw new AuthError(400, 'Name must be between 2 and 80 characters.');
  }
  return name.trim();
}

function validatePhone(phone) {
  if (typeof phone !== 'string' || !/^\d{10}$/.test(phone.trim())) {
    throw new AuthError(400, 'Phone must be a 10-digit number.');
  }
  return phone.trim();
}

function validateEmail(email) {
  if (email === undefined || email === null || email === '') return undefined;
  if (
    typeof email !== 'string' ||
    email.trim().length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    throw new AuthError(400, 'Enter a valid email address.');
  }
  return normalizeEmail(email);
}

function duplicateAccountError(error) {
  if (error && error.code === 11000) {
    return new AuthError(409, 'That phone number or email already belongs to an account.');
  }
  return error;
}

class AuthService {
  constructor({ models, config, now = () => new Date() }) {
    this.models = models;
    this.config = config;
    this.now = now;
    this.pepper = Buffer.from(config.argon2Pepper);
  }

  async hashPassword(password) {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
      secret: this.pepper,
    });
  }

  async verifyPassword(hash, password) {
    try {
      return await argon2.verify(hash, password, { secret: this.pepper });
    } catch {
      return false;
    }
  }

  profile(user) {
    return {
      id: user._id.toString(),
      name: user.name,
      ...(user.email ? { email: user.email } : {}),
      phone: user.phone,
      role: user.role,
      status: user.status,
      vendorId: null,
    };
  }

  async issueTokens(user, family = randomUUID()) {
    const userId = user._id.toString();
    const refreshToken = await signJwt(
      { sub: userId, family, jti: randomUUID(), tokenType: 'refresh' },
      this.config.jwtRefreshSecret,
      this.config.jwtRefreshTtl,
    );
    const accessToken = await signJwt(
      { sub: userId, role: user.role, jti: randomUUID(), tokenType: 'access' },
      this.config.jwtAccessSecret,
      this.config.jwtAccessTtl,
    );

    await this.models.User.updateOne(
      { _id: user._id, status: 'active' },
      { $set: { refreshTokenFamily: family, refreshTokenHash: sha256(refreshToken) } },
    );
    return { accessToken, refreshToken };
  }

  async login(body) {
    assertOnlyFields(body, ['identifier', 'password']);
    const identifier =
      typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
    const password = body.password;
    if (!identifier || identifier.length > 254 || typeof password !== 'string') {
      throw new AuthError(400, 'Identifier and password are required.');
    }
    if (password.length < 8 || password.length > 128) {
      throw new AuthError(400, 'Invalid credentials.');
    }

    const query = identifier.includes('@') ? { email: identifier } : { phone: identifier };
    const user = await this.models.User.findOne(query).select('+passwordHash').exec();
    if (!user || !(await this.verifyPassword(user.passwordHash, password))) {
      if (!user) await this.hashPassword(password);
      throw new AuthError(401, 'Invalid credentials.');
    }
    if (user.status !== 'active') {
      throw new AuthError(401, `Account is ${user.status}.`);
    }
    if (!['customer', 'delivery'].includes(user.role)) {
      throw new AuthError(401, 'Invalid credentials.');
    }

    user.lastLoginAt = this.now();
    await user.save();
    const tokens = await this.issueTokens(user);
    return { user: this.profile(user), ...tokens };
  }

  async requestOtp(body) {
    assertOnlyFields(body, ['phone']);
    const phone = validatePhone(body.phone);
    const { RegistrationOtp } = this.models;
    const latest = await RegistrationOtp.findOne({ phone })
      .sort({ createdAt: -1 })
      .select('createdAt')
      .lean()
      .exec();
    if (latest?.createdAt && this.now() - latest.createdAt < OTP_RESEND_COOLDOWN_MS) {
      throw new AuthError(429, 'Please wait before requesting another OTP.');
    }

    const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = new Date(this.now().getTime() + OTP_TTL_MS);
    const record = await RegistrationOtp.create({
      phone,
      otpHash: sha256(otp),
      attempts: 0,
      expiresAt,
    });

    try {
      if (this.config.nodeEnv === 'production') {
        await this.sendOtp(phone, otp);
      }
    } catch (error) {
      await RegistrationOtp.deleteOne({ _id: record._id });
      throw error;
    }

    return {
      requestId: record._id.toString(),
      expiresInSec: OTP_TTL_MS / 1000,
      ...(this.config.nodeEnv === 'production' ? {} : { devOtp: otp }),
    };
  }

  async sendOtp(phone, otp) {
    if (!this.config.msg91AuthKey || !this.config.msg91SenderId) {
      throw new AuthError(503, 'Phone verification is temporarily unavailable.');
    }

    let response;
    try {
      response = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: {
          authkey: this.config.msg91AuthKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: this.config.msg91SenderId,
          recipients: [{ mobiles: `91${phone}`, body: `Your SmartMart verification code is ${otp}.` }],
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new AuthError(503, 'Unable to send the verification code right now.');
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error(`MSG91 OTP request failed with status ${response.status}: ${detail.slice(0, 200)}`);
      throw new AuthError(503, 'Unable to send the verification code right now.');
    }
  }

  async verifyOtp(body) {
    assertOnlyFields(body, ['requestId', 'phone', 'otp']);
    const phone = validatePhone(body.phone);
    const invalid = new AuthError(400, 'Invalid or expired OTP request.');
    if (
      typeof body.requestId !== 'string' ||
      !Types.ObjectId.isValid(body.requestId) ||
      typeof body.otp !== 'string' ||
      !/^\d{6}$/.test(body.otp)
    ) {
      throw invalid;
    }

    const record = await this.models.RegistrationOtp.findById(body.requestId)
      .select('+otpHash')
      .exec();
    if (
      !record ||
      record.phone !== phone ||
      record.consumedAt ||
      record.expiresAt <= this.now()
    ) {
      throw invalid;
    }
    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      throw new AuthError(400, 'Too many incorrect attempts. Request a new OTP.');
    }

    if (!safeEqual(sha256(body.otp), record.otpHash)) {
      const failedAttempt = await this.models.RegistrationOtp.updateOne(
        {
          _id: record._id,
          attempts: { $lt: OTP_MAX_ATTEMPTS },
          verifiedAt: null,
          consumedAt: null,
          expiresAt: { $gt: this.now() },
        },
        { $inc: { attempts: 1 } },
      );
      if (failedAttempt.modifiedCount === 0 || record.attempts + 1 >= OTP_MAX_ATTEMPTS) {
        throw new AuthError(400, 'Too many incorrect attempts. Request a new OTP.');
      }
      throw invalid;
    }

    const verifiedRecord = await this.models.RegistrationOtp.findOneAndUpdate(
      {
        _id: record._id,
        phone,
        attempts: { $lt: OTP_MAX_ATTEMPTS },
        consumedAt: null,
        expiresAt: { $gt: this.now() },
      },
      { $set: { verifiedAt: this.now() } },
      { returnDocument: 'after' },
    ).exec();
    if (!verifiedRecord) {
      throw new AuthError(400, 'Invalid or expired OTP request.');
    }
    const registrationToken = await signJwt(
      {
        requestId: verifiedRecord._id.toString(),
        phone: verifiedRecord.phone,
        purpose: 'registration',
      },
      this.config.jwtAccessSecret,
      REGISTRATION_TOKEN_TTL,
    );
    return { registrationToken, expiresInSec: REGISTRATION_TOKEN_TTL_SECONDS };
  }

  async decodeRegistrationToken(token) {
    let payload;
    try {
      payload = await verifyJwt(token, this.config.jwtAccessSecret);
    } catch {
      throw new AuthError(401, 'Invalid or expired registration token.');
    }
    if (
      payload.purpose !== 'registration' ||
      !Types.ObjectId.isValid(payload.requestId) ||
      typeof payload.phone !== 'string'
    ) {
      throw new AuthError(401, 'Invalid or expired registration token.');
    }
    return payload;
  }

  async registerCustomer(body) {
    assertOnlyFields(body, ['registrationToken', 'name', 'password', 'email']);
    const name = validateName(body.name);
    validatePassword(body.password);
    const email = validateEmail(body.email);
    if (typeof body.registrationToken !== 'string' || !body.registrationToken) {
      throw new AuthError(400, 'A verified registration token is required.');
    }

    const token = await this.decodeRegistrationToken(body.registrationToken);
    const session = await this.models.User.db.startSession();
    let created;
    try {
      await session.withTransaction(async () => {
        const record = await this.models.RegistrationOtp.findById(token.requestId)
          .session(session)
          .exec();
        if (
          !record ||
          record.phone !== token.phone ||
          !record.verifiedAt ||
          record.consumedAt
        ) {
          throw new AuthError(401, 'Invalid or expired registration token.');
        }

        [created] = await this.models.User.create(
          [
            {
              name,
              email,
              phone: record.phone,
              passwordHash: await this.hashPassword(body.password),
              role: 'customer',
              status: 'active',
            },
          ],
          { session },
        );
        record.consumedAt = this.now();
        await record.save({ session });
      });
    } catch (error) {
      throw duplicateAccountError(error);
    } finally {
      await session.endSession();
    }
    if (!created) throw new AuthError(409, 'Registration did not complete.');
    const tokens = await this.issueTokens(created);
    return { user: this.profile(created), ...tokens };
  }

  async applyRider(body) {
    assertOnlyFields(body, ['name', 'email', 'phone', 'password', 'vehicleType']);
    const name = validateName(body.name);
    const phone = validatePhone(body.phone);
    const email = validateEmail(body.email);
    validatePassword(body.password);
    const vehicleType = body.vehicleType;
    if (!['bicycle', 'scooter', 'motorcycle', 'ev_scooter'].includes(vehicleType)) {
      throw new AuthError(400, 'Choose a valid vehicle type.');
    }

    const passwordHash = await this.hashPassword(body.password);
    const session = await this.models.User.db.startSession();
    let partner;
    try {
      await session.withTransaction(async () => {
        const [user] = await this.models.User.create(
          [
            {
              name,
              email,
              phone,
              passwordHash,
              role: 'delivery',
              status: 'pending',
            },
          ],
          { session },
        );
        [partner] = await this.models.DeliveryPartner.create(
          [
            {
              userId: user._id,
              vendorId: null,
              vehicleType,
              isAvailable: false,
              isOnline: false,
              status: 'pending',
            },
          ],
          { session },
        );
      });
    } catch (error) {
      throw duplicateAccountError(error);
    } finally {
      await session.endSession();
    }
    if (!partner) throw new AuthError(409, 'Application did not complete.');
    return { applicationId: partner._id.toString(), partnerId: partner._id.toString(), status: 'pending' };
  }

  async refresh(token) {
    let payload;
    try {
      payload = await verifyJwt(token, this.config.jwtRefreshSecret);
    } catch {
      throw new AuthError(401, 'Invalid refresh token.');
    }
    if (payload.tokenType !== 'refresh' || !payload.sub || !payload.family) {
      throw new AuthError(401, 'Invalid refresh token.');
    }

    const user = await this.models.User.findById(payload.sub)
      .select('+refreshTokenHash +refreshTokenFamily')
      .exec();
    if (!user) throw new AuthError(401, 'Invalid refresh token.');

    const presentedHash = sha256(token);
    if (!safeEqual(user.refreshTokenHash, presentedHash)) {
      await this.models.User.updateOne(
        { _id: user._id },
        { $set: { refreshTokenHash: null, refreshTokenFamily: null } },
      );
      throw new AuthError(401, 'Session revoked. Please sign in again.');
    }
    if (user.status !== 'active' || user.refreshTokenFamily !== payload.family) {
      throw new AuthError(401, 'Account is not active.');
    }

    const nextRefreshToken = await signJwt(
      { sub: user._id.toString(), family: payload.family, jti: randomUUID(), tokenType: 'refresh' },
      this.config.jwtRefreshSecret,
      this.config.jwtRefreshTtl,
    );
    const accessToken = await signJwt(
      { sub: user._id.toString(), role: user.role, jti: randomUUID(), tokenType: 'access' },
      this.config.jwtAccessSecret,
      this.config.jwtAccessTtl,
    );

    const rotated = await this.models.User.updateOne(
      { _id: user._id, refreshTokenHash: presentedHash, refreshTokenFamily: payload.family },
      { $set: { refreshTokenHash: sha256(nextRefreshToken) } },
    );
    if (rotated.modifiedCount !== 1) {
      await this.models.User.updateOne(
        { _id: user._id },
        { $set: { refreshTokenHash: null, refreshTokenFamily: null } },
      );
      throw new AuthError(401, 'Session revoked. Please sign in again.');
    }
    return { accessToken, refreshToken: nextRefreshToken };
  }

  async authenticate(accessToken) {
    let payload;
    try {
      payload = await verifyJwt(accessToken, this.config.jwtAccessSecret);
    } catch {
      throw new AuthError(401, 'Invalid or expired access token.');
    }
    if (payload.tokenType !== 'access' || !payload.sub) {
      throw new AuthError(401, 'Invalid access token.');
    }
    const user = await this.models.User.findById(payload.sub).exec();
    if (!user || user.status !== 'active') {
      throw new AuthError(401, 'Account is not active.');
    }
    return user;
  }

  async updateProfile(user, body) {
    assertOnlyFields(body, ['name', 'email', 'phoneToken', 'currentPassword']);
    const hasIdentifierChange = body.email !== undefined || body.phoneToken !== undefined;
    if (body.name === undefined && !hasIdentifierChange) {
      throw new AuthError(400, 'Nothing to update.');
    }
    if (hasIdentifierChange) {
      if (typeof body.currentPassword !== 'string' || !body.currentPassword) {
        throw new AuthError(400, 'Current password is required to change email or phone.');
      }
      const account = await this.models.User.findById(user._id).select('+passwordHash').exec();
      if (!account || !(await this.verifyPassword(account.passwordHash, body.currentPassword))) {
        throw new AuthError(400, 'Incorrect password.');
      }
    }

    const patch = {};
    const unset = {};
    if (body.name !== undefined) patch.name = validateName(body.name);
    if (body.email !== undefined) {
      const email = validateEmail(body.email);
      if (email) patch.email = email;
      else unset.email = 1;
    }

    let phoneToken;
    if (body.phoneToken) phoneToken = await this.decodeRegistrationToken(body.phoneToken);

    const session = await this.models.User.db.startSession();
    try {
      await session.withTransaction(async () => {
        if (phoneToken) {
          const record = await this.models.RegistrationOtp.findById(phoneToken.requestId)
            .session(session)
            .exec();
          if (
            !record ||
            record.phone !== phoneToken.phone ||
            !record.verifiedAt ||
            record.consumedAt
          ) {
            throw new AuthError(400, 'Invalid or expired phone verification.');
          }
          patch.phone = record.phone;
          record.consumedAt = this.now();
          await record.save({ session });
        }
        const update = {};
        if (Object.keys(patch).length > 0) update.$set = patch;
        if (Object.keys(unset).length > 0) update.$unset = unset;
        await this.models.User.updateOne({ _id: user._id }, update, { session }).exec();
      });
    } catch (error) {
      throw duplicateAccountError(error);
    } finally {
      await session.endSession();
    }
    const updated = await this.models.User.findById(user._id).exec();
    return this.profile(updated);
  }

  async deleteCustomer(user, body) {
    assertOnlyFields(body, ['password']);
    if (user.role !== 'customer') {
      throw new AuthError(403, 'Only customer accounts can be closed from the app.');
    }
    if (typeof body.password !== 'string' || !body.password) {
      throw new AuthError(400, 'Password is required.');
    }
    const account = await this.models.User.findById(user._id).select('+passwordHash').exec();
    if (!account || !(await this.verifyPassword(account.passwordHash, body.password))) {
      throw new AuthError(400, 'Incorrect password.');
    }
    const deletedAt = this.now();
    await this.models.User.updateOne(
      { _id: user._id },
      {
        $set: {
          name: 'Deleted user',
          phone: `deleted-${user._id.toString()}`,
          passwordHash: await this.hashPassword(randomUUID()),
          status: 'suspended',
          deletedAt,
          refreshTokenHash: null,
          refreshTokenFamily: null,
        },
        $unset: { email: '' },
      },
    );
    return { deleted: true };
  }
}

function assertOnlyFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AuthError(400, 'Request body must be an object.');
  }
  const unexpected = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unexpected.length > 0) {
    throw new AuthError(400, `Unexpected field: ${unexpected[0]}.`);
  }
}

module.exports = { AuthError, AuthService, assertOnlyFields };
