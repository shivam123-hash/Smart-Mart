const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const { createAuthRouter } = require('./auth/authRoutes');
const { createHomeRouter } = require('./home/homeRoutes');
const { createCartCheckoutRouter } = require('./home/cartCheckoutRoutes');
const { createNotificationsRouter } = require('./home/notificationsRoutes');
const { createHomeModels } = require('./home/models');

const createApp = ({ razorpay, keyId, keySecret, auth, home }) => {
  const app = express();
  const checkoutRateLimit = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  if (auth) {
    const homeModels = home?.models ?? createHomeModels();
    app.use('/api/v1/auth', createAuthRouter(auth));
    app.use(
      '/api/v1',
      createHomeRouter({
        auth,
        models: homeModels,
      }),
    );
    app.use(
      '/api/v1',
      createNotificationsRouter({
        auth,
        models: homeModels,
      }),
    );
    app.use('/api/v1/checkout', checkoutRateLimit);
    app.use('/api/v1/payments', checkoutRateLimit);
    const cartCheckoutRouter = createCartCheckoutRouter({
      auth,
      models: homeModels,
      razorpay,
      keyId,
      keySecret,
    });
    app.use('/api/v1', cartCheckoutRouter);
    app.locals.sweepExpiredPayments = cartCheckoutRouter.sweepExpiredPayments;
  }

  app.get('/health', (_request, response) => {
    response.json({ status: 'ok' });
  });

  return app;
};

module.exports = { createApp };
