const express = require('express');
const mongoose = require('mongoose');
const { AuthError, AuthService } = require('../auth/authService');
const { createAuthenticate } = require('../auth/authRoutes');
const { createHomeModels } = require('./models');

const DEFAULT_PREFERENCES = Object.freeze({
  push: true,
  email: true,
  sms: true,
  orderUpdates: true,
  offers: true,
});
const PREFERENCE_KEYS = new Set(Object.keys(DEFAULT_PREFERENCES));
const MAX_PAGE_SIZE = 100;

class NotificationApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'NotificationApiError';
    this.status = status;
  }
}

function pagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new NotificationApiError(400, 'page must be a positive integer.');
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new NotificationApiError(
      400,
      `limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
    );
  }
  return { page, limit, skip: (page - 1) * limit };
}

function unreadFilter(raw) {
  if (raw === undefined || raw === 'false') return false;
  if (raw === 'true') return true;
  throw new NotificationApiError(400, 'unreadOnly must be true or false.');
}

function notificationView(notification) {
  return {
    id: notification._id.toString(),
    type: notification.type,
    title: notification.title,
    body: notification.body,
    data: notification.data ?? null,
    readAt: notification.readAt ? new Date(notification.readAt).toISOString() : null,
    createdAt: new Date(notification.createdAt).toISOString(),
  };
}

function preferencesView(user) {
  return { ...DEFAULT_PREFERENCES, ...(user?.notificationPrefs ?? {}) };
}

function createNotificationsRouter({ auth, models = createHomeModels() }) {
  const router = express.Router();
  const authService = new AuthService({ models: auth.models, config: auth.config });
  const authenticate = createAuthenticate(authService);

  router.get('/notifications', authenticate, async (request, response) => {
    const { page, limit, skip } = pagination(request.query);
    const filter = { userId: request.authUser._id };
    if (unreadFilter(request.query.unreadOnly)) filter.readAt = null;
    const [rows, total] = await Promise.all([
      models.Notification.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      models.Notification.countDocuments(filter).exec(),
    ]);
    response.json({
      data: rows.map(notificationView),
      meta: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  });

  router.get('/notifications/unread-count', authenticate, async (request, response) => {
    const count = await models.Notification.countDocuments({
      userId: request.authUser._id,
      readAt: null,
    }).exec();
    response.json({ count });
  });

  router.get('/notifications/preferences', authenticate, async (request, response) => {
    const user = await auth.models.User.findById(request.authUser._id)
      .select('notificationPrefs')
      .lean()
      .exec();
    if (!user) throw new NotificationApiError(404, 'Account not found.');
    response.json(preferencesView(user));
  });

  router.patch('/notifications/preferences', authenticate, async (request, response) => {
    const body = request.body;
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length === 0 ||
      Object.keys(body).some(key => !PREFERENCE_KEYS.has(key)) ||
      Object.values(body).some(value => typeof value !== 'boolean')
    ) {
      throw new NotificationApiError(
        400,
        'Provide one or more supported notification preferences as booleans.',
      );
    }

    const user = await auth.models.User.findByIdAndUpdate(
      request.authUser._id,
      { $set: Object.fromEntries(
        Object.entries(body).map(([key, value]) => [`notificationPrefs.${key}`, value]),
      ) },
      { new: true, runValidators: true },
    )
      .select('notificationPrefs')
      .lean()
      .exec();
    if (!user) throw new NotificationApiError(404, 'Account not found.');
    response.json(preferencesView(user));
  });

  router.patch('/notifications/:id/read', authenticate, async (request, response) => {
    if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
      throw new NotificationApiError(404, 'Notification not found.');
    }
    const filter = { _id: request.params.id, userId: request.authUser._id };
    const updated = await models.Notification.findOneAndUpdate(
      { ...filter, readAt: null },
      { $set: { readAt: new Date() } },
      { returnDocument: 'after' },
    )
      .lean()
      .exec();
    const notification =
      updated ?? (await models.Notification.findOne(filter).lean().exec());
    if (!notification) throw new NotificationApiError(404, 'Notification not found.');
    response.json(notificationView(notification));
  });

  router.post('/notifications/read-all', authenticate, async (request, response) => {
    const result = await models.Notification.updateMany(
      { userId: request.authUser._id, readAt: null },
      { $set: { readAt: new Date() } },
    ).exec();
    response.json({ updated: result.modifiedCount });
  });

  router.delete('/notifications/:id', authenticate, async (request, response) => {
    if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
      throw new NotificationApiError(404, 'Notification not found.');
    }
    const result = await models.Notification.deleteOne({
      _id: request.params.id,
      userId: request.authUser._id,
    }).exec();
    if (result.deletedCount === 0) {
      throw new NotificationApiError(404, 'Notification not found.');
    }
    response.json({ deleted: true });
  });

  router.delete('/notifications', authenticate, async (request, response) => {
    const result = await models.Notification.deleteMany({
      userId: request.authUser._id,
    }).exec();
    response.json({ deleted: result.deletedCount });
  });

  router.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    const status =
      error instanceof AuthError || error instanceof NotificationApiError
        ? error.status
        : 500;
    if (status >= 500) console.error('Notification API request failed:', error);
    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title: status === 500 ? 'Internal Server Error' : 'Request failed',
        status,
        detail:
          status === 500
            ? 'An unexpected server error occurred.'
            : error.message,
      });
  });

  return router;
}

module.exports = { createNotificationsRouter };
