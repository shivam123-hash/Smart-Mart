require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });

const Razorpay = require('razorpay');
const mongoose = require('mongoose');
const { createApp } = require('./app');
const { createAuthModels } = require('./auth/models');
const { createHomeModels } = require('./home/models');

function required(name, minLength = 1) {
  const value = process.env[name];
  if (!value || value.length < minLength) {
    throw new Error(`${name} must be configured with at least ${minLength} characters.`);
  }
  return value;
}

async function start() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('NODE_ENV must be development, test, or production.');
  }
  const port = Number(process.env.PORT || 4001);
  const mongoUri = required('MONGODB_URI');
  const mongoDbName = required('MONGODB_DB_NAME');
  const jwtAccessSecret = required('JWT_ACCESS_SECRET', 32);
  const jwtRefreshSecret = required('JWT_REFRESH_SECRET', 32);
  const argon2Pepper = required('ARGON2_PEPPER', 32);
  if (jwtAccessSecret === jwtRefreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port.');
  }

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (Boolean(process.env.MSG91_AUTH_KEY) !== Boolean(process.env.MSG91_SENDER_ID)) {
    throw new Error('Configure both MSG91_AUTH_KEY and MSG91_SENDER_ID or neither.');
  }
  if (Boolean(keyId) !== Boolean(keySecret)) {
    throw new Error('Configure both Razorpay test credentials or neither.');
  }
  if (keyId && !keyId.startsWith('rzp_test_')) {
    throw new Error('This demo backend only permits Razorpay test-mode keys (rzp_test_).');
  }

  await mongoose.connect(mongoUri, { dbName: mongoDbName });
  const authModels = createAuthModels();
  const homeModels = createHomeModels();
  await Promise.all(
    [...Object.values(authModels), ...Object.values(homeModels)].map((model) => model.init()),
  );

  const razorpay = keyId ? new Razorpay({ key_id: keyId, key_secret: keySecret }) : null;
  const app = createApp({
    razorpay,
    keyId,
    keySecret,
    auth: {
      models: authModels,
      config: {
        nodeEnv,
        jwtAccessSecret,
        jwtRefreshSecret,
        jwtAccessTtl: process.env.JWT_ACCESS_TTL || '15m',
        jwtRefreshTtl: process.env.JWT_REFRESH_TTL || '7d',
        argon2Pepper,
        refreshCookieName: process.env.REFRESH_COOKIE_NAME || 'smartmart_rt',
        msg91AuthKey: process.env.MSG91_AUTH_KEY,
        msg91SenderId: process.env.MSG91_SENDER_ID,
      },
    },
    home: { models: homeModels },
  });

  const paymentSweepTimer = setInterval(() => {
    void app.locals.sweepExpiredPayments?.().catch((error) => {
      console.error('Payment expiry sweep failed:', error);
    });
  }, 60 * 1000);
  paymentSweepTimer.unref();

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Smart Mart API listening on port ${port} (${nodeEnv}).`);
  });

  const shutdown = async () => {
    clearInterval(paymentSweepTimer);
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Smart Mart API failed to start:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { start };
