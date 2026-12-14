const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { AuthError, AuthService } = require('./authService');
const { createAuthModels } = require('./models');

const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function limiter(limit) {
  return rateLimit({
    windowMs: 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_request, response) => {
      response.status(429).type('application/problem+json').json({
        type: 'about:blank',
        title: 'Too many requests',
        status: 429,
        detail: 'Too many attempts. Please wait and try again.',
      });
    },
  });
}

function cookieOptions(config) {
  return {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  };
}

function setRefreshCookie(response, token, config) {
  response.cookie(config.refreshCookieName, token, cookieOptions(config));
}

function clearRefreshCookie(response, config) {
  const { maxAge: _maxAge, ...options } = cookieOptions(config);
  response.clearCookie(config.refreshCookieName, options);
}

function createAuthenticate(auth) {
  return async (request, _response, next) => {
    try {
      const header = request.get('authorization') || '';
      const match = /^Bearer\s+(.+)$/i.exec(header);
      if (!match) throw new AuthError(401, 'Authentication is required.');
      request.authUser = await auth.authenticate(match[1]);
      next();
    } catch (error) {
      next(error);
    }
  };
}

function createAuthRouter({ config, models = createAuthModels() }) {
  const router = express.Router();
  const auth = new AuthService({ models, config });
  const authenticate = createAuthenticate(auth);

  router.post('/login', limiter(5), async (request, response) => {
    const result = await auth.login(request.body);
    setRefreshCookie(response, result.refreshToken, config);
    response.status(200).json({ accessToken: result.accessToken, user: result.user });
  });

  router.post('/refresh', limiter(20), async (request, response) => {
    const token = request.cookies?.[config.refreshCookieName];
    if (!token) throw new AuthError(401, 'No refresh token.');
    const result = await auth.refresh(token);
    setRefreshCookie(response, result.refreshToken, config);
    response.status(200).json({ accessToken: result.accessToken });
  });

  router.post('/logout', authenticate, async (request, response) => {
    await models.User.updateOne(
      { _id: request.authUser._id },
      { $set: { refreshTokenHash: null, refreshTokenFamily: null } },
    );
    clearRefreshCookie(response, config);
    response.status(204).end();
  });

  router.get('/me', authenticate, (_request, response) => {
    response.json(auth.profile(_request.authUser));
  });

  router.patch('/me', authenticate, async (request, response) => {
    response.json(await auth.updateProfile(request.authUser, request.body));
  });

  router.delete('/me', authenticate, async (request, response) => {
    const result = await auth.deleteCustomer(request.authUser, request.body);
    clearRefreshCookie(response, config);
    response.json(result);
  });

  router.post('/register/request-otp', limiter(3), async (request, response) => {
    response.json(await auth.requestOtp(request.body));
  });

  router.post('/register/verify-otp', limiter(10), async (request, response) => {
    response.json(await auth.verifyOtp(request.body));
  });

  router.post('/register', limiter(10), async (request, response) => {
    const result = await auth.registerCustomer(request.body);
    setRefreshCookie(response, result.refreshToken, config);
    response.status(201).json({ accessToken: result.accessToken, user: result.user });
  });

  router.post('/apply/rider', limiter(5), async (request, response) => {
    response.status(201).json(await auth.applyRider(request.body));
  });

  router.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);

    const status = error instanceof AuthError ? error.status : 500;
    if (status >= 500) {
      console.error('Authentication request failed:', error);
    }
    const detail =
      status === 500 ? 'An unexpected server error occurred.' : error.message;
    response.status(status).type('application/problem+json').json({
      type: 'about:blank',
      title: status === 500 ? 'Internal Server Error' : 'Request failed',
      status,
      detail,
    });
  });

  return router;
}

module.exports = { createAuthRouter, createAuthenticate };
