const express = require('express');
const mongoose = require('mongoose');
const { AuthError, AuthService } = require('../auth/authService');
const { createAuthenticate } = require('../auth/authRoutes');
const { createHomeModels } = require('./models');

const AISLE_ORDER = [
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
const AISLE_KEYS = new Set(AISLE_ORDER);
const MAX_PAGE_SIZE = 100;
const MAX_REORDER_QTY = 99;
const MAX_WISHLIST_ITEMS = 200;
const ORDER_RATING_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const ORDER_STATUSES = new Set([
  'placed',
  'pending',
  'processing',
  'confirmed',
  'accepted',
  'preparing',
  'packing',
  'ready_for_pickup',
  'assigned',
  'picked_up',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'rejected',
]);

class HomeApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HomeApiError';
    this.status = status;
  }
}

function pagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new HomeApiError(400, 'page must be a positive integer.');
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new HomeApiError(
      400,
      `limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
    );
  }
  return { page, limit, skip: (page - 1) * limit };
}

function paginated(data, total, page, limit) {
  return {
    data,
    meta: { total, page, limit, pages: Math.ceil(total / limit) },
  };
}

function availableQuantity(inventory) {
  return Math.max(0, (inventory?.stock ?? 0) - (inventory?.reserved ?? 0));
}

function locationView(location) {
  const coordinates = location?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return null;
  return { lat: coordinates[1], lng: coordinates[0] };
}

function storeView(vendor, distanceKm = null) {
  return {
    id: vendor._id.toString(),
    slug: vendor.slug,
    storeName: vendor.storeName,
    description: vendor.description ?? null,
    logoUrl: vendor.logoUrl ?? null,
    bannerUrl: vendor.bannerUrl ?? null,
    city: vendor.address?.city || vendor.city || '',
    location: locationView(vendor.location),
    isOpen: Boolean(vendor.isOpen),
    rating: vendor.rating ?? vendor.ratingAvg ?? 0,
    serviceRadiusKm: vendor.serviceRadiusKm ?? 5,
    codEnabled: Boolean(vendor.codEnabled),
    distanceKm,
  };
}

function productView(product, category, inventory) {
  const availableQty = availableQuantity(inventory);
  const calculatedDiscount =
    product.mrp > 0
      ? Math.max(
          0,
          Math.round(((product.mrp - product.price) / product.mrp) * 100),
        )
      : 0;
  return {
    id: product._id.toString(),
    name: product.name,
    slug: product.slug,
    brand: product.brand ?? null,
    images: product.images ?? [],
    unit: product.unit,
    unitValue: product.unitValue,
    mrp: product.mrp,
    price: product.price,
    discountPct:
      product.discountPct > 0 ? product.discountPct : calculatedDiscount,
    categoryId: product.categoryId.toString(),
    aisleKey: category?.aisleKey ?? null,
    inStock: availableQty > 0,
    availableQty,
    ratingAvg: product.ratingAvg ?? 0,
    ratingCount: product.ratingCount ?? 0,
  };
}

function maskedName(name) {
  const parts = typeof name === 'string' ? name.trim().split(/\s+/) : [];
  if (!parts[0]) return 'A customer';
  if (parts.length === 1) return parts[0];
  const lastInitial = parts[parts.length - 1].replace(/\.$/, '').charAt(0);
  return lastInitial ? `${parts[0]} ${lastInitial}.` : parts[0];
}

function isDelivered(status) {
  return String(status).toLowerCase() === 'delivered';
}

function orderSummary(order, vendor) {
  return {
    id: order._id.toString(),
    orderNo: order.orderNo,
    status: order.status,
    placedAt: (order.placedAt ?? order.createdAt).toISOString(),
    itemCount: order.items.reduce((total, item) => total + item.qty, 0),
    grandTotal: order.pricing?.grandTotal ?? 0,
    payment: {
      method: order.payment?.method ?? 'unknown',
      status: order.payment?.status ?? 'unknown',
    },
    store: vendor
      ? {
          id: vendor._id.toString(),
          storeName: vendor.storeName,
          slug: vendor.slug,
        }
      : null,
    preview: order.items.slice(0, 3).map(item => item.name),
  };
}

function statusHistoryView(order) {
  const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  if (history.length > 0) {
    return history.map(event => ({
      from: event.from ?? null,
      to: event.to,
      byRole: event.byRole ?? null,
      reason: event.reason ?? null,
      at: new Date(event.at).toISOString(),
    }));
  }
  if (order.status === 'placed' && order.placedAt) {
    return [{
      from: null,
      to: 'placed',
      byRole: 'customer',
      reason: null,
      at: new Date(order.placedAt).toISOString(),
    }];
  }
  return [];
}

function orderDetailView(order, vendor) {
  const history = statusHistoryView(order);
  const acceptedEvent = history.find(event =>
    ['accepted', 'confirmed'].includes(event.to.toLowerCase()),
  );
  const address = order.address;
  return {
    ...orderSummary(order, vendor),
    items: order.items.map(item => ({
      productId: item.productId.toString(),
      name: item.name,
      image: item.image ?? null,
      unit: item.unit ?? 'piece',
      price: item.price,
      qty: item.qty,
      lineTotal: item.lineTotal ?? item.price * item.qty,
      fulfilled: item.fulfilled !== false,
    })),
    pricing: {
      itemsSubtotal: order.pricing?.itemsSubtotal ?? 0,
      discount: order.pricing?.discount ?? 0,
      deliveryFee: order.pricing?.deliveryFee ?? 0,
      taxes: order.pricing?.taxes ?? 0,
      grandTotal: order.pricing?.grandTotal ?? 0,
    },
    address: address
      ? {
          label: address.label ?? null,
          line1: address.line1,
          line2: address.line2 ?? null,
          city: address.city,
          state: address.state ?? null,
          pincode: address.pincode,
          location: locationView(address.location),
          phone: address.phone,
        }
      : null,
    statusHistory: history,
    cancellation: order.cancellation
      ? {
          by: order.cancellation.by ?? null,
          reason: order.cancellation.reason ?? null,
          at: order.cancellation.at
            ? new Date(order.cancellation.at).toISOString()
            : null,
        }
      : null,
    canCancel:
      order.status === 'placed' &&
      order.payment?.status === 'pending' &&
      ['cod', 'online'].includes(order.payment?.method),
    acceptedAt: acceptedEvent?.at ?? null,
    deliveredAt: order.deliveredAt
      ? new Date(order.deliveredAt).toISOString()
      : null,
    rating: order.customerRating
      ? {
          storeRating: order.customerRating.store,
          riderRating: order.customerRating.rider ?? null,
          comment: order.customerRating.comment ?? null,
        }
      : null,
  };
}

function parseOrderStatuses(query) {
  if (query.status === undefined) return [];
  const values = Array.isArray(query.status) ? query.status : [query.status];
  const statuses = values
    .flatMap(value => String(value).split(','))
    .map(status => status.trim().toLowerCase())
    .filter(Boolean);
  if (
    statuses.length > ORDER_STATUSES.size ||
    statuses.some(status => !ORDER_STATUSES.has(status))
  ) {
    throw new HomeApiError(400, 'One or more order statuses are not supported.');
  }
  return [...new Set(statuses)];
}

function requireCustomer(request, _response, next) {
  if (request.authUser.role !== 'customer') {
    next(
      new AuthError(
        403,
        'This endpoint is available to customer accounts only.',
      ),
    );
    return;
  }
  next();
}

function createHomeRouter({ auth, models = createHomeModels() }) {
  const router = express.Router();
  const authService = new AuthService({
    models: auth.models,
    config: auth.config,
  });
  const authenticate = createAuthenticate(authService);

  router.get('/stores', async (request, response) => {
    const { page, limit, skip } = pagination(request.query);
    const filter = { status: 'approved' };
    if (request.query.q !== undefined) {
      const q = String(request.query.q).trim();
      if (q.length > 100)
        throw new HomeApiError(400, 'q must be 100 characters or fewer.');
      if (q)
        filter.storeName = {
          $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
          $options: 'i',
        };
    }
    const [vendors, total] = await Promise.all([
      models.Vendor.find(filter)
        .sort({ rating: -1, storeName: 1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      models.Vendor.countDocuments(filter).exec(),
    ]);
    response.json(
      paginated(
        vendors.map(vendor => storeView(vendor)),
        total,
        page,
        limit,
      ),
    );
  });

  router.get('/products', async (request, response) => {
    const { page, limit, skip } = pagination(request.query);
    const q =
      request.query.q === undefined ? '' : String(request.query.q).trim();
    if (q.length > 100)
      throw new HomeApiError(400, 'q must be 100 characters or fewer.');
    const aisleKey =
      request.query.aisleKey === undefined
        ? ''
        : String(request.query.aisleKey).trim().toLowerCase();
    if (aisleKey && aisleKey !== 'all' && !AISLE_KEYS.has(aisleKey)) {
      throw new HomeApiError(400, 'aisleKey is not supported.');
    }

    const openStores = await models.Vendor.find({
      status: 'approved',
      isOpen: true,
    })
      .select('_id')
      .lean()
      .exec();
    const filter = {
      vendorId: { $in: openStores.map(store => store._id) },
      isActive: true,
    };
    if (aisleKey && aisleKey !== 'all') {
      const categories = await models.Category.find({
        aisleKey,
        isActive: true,
      })
        .select('_id')
        .lean()
        .exec();
      filter.categoryId = { $in: categories.map(category => category._id) };
    }
    if (q) filter.$text = { $search: q };

    const projection = q ? { score: { $meta: 'textScore' } } : undefined;
    const sort = q ? { score: { $meta: 'textScore' } } : { createdAt: -1 };
    const [products, total] = await Promise.all([
      models.Product.find(filter, projection)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      models.Product.countDocuments(filter).exec(),
    ]);
    const productIds = products.map(product => product._id);
    const vendorIds = [
      ...new Set(products.map(product => product.vendorId.toString())),
    ].map(id => new mongoose.Types.ObjectId(id));
    const categoryIds = [
      ...new Set(products.map(product => product.categoryId.toString())),
    ].map(id => new mongoose.Types.ObjectId(id));
    const [inventory, vendors, categories] = await Promise.all([
      models.Inventory.find({ productId: { $in: productIds } })
        .lean()
        .exec(),
      models.Vendor.find({ _id: { $in: vendorIds } })
        .lean()
        .exec(),
      models.Category.find({ _id: { $in: categoryIds } })
        .select('aisleKey')
        .lean()
        .exec(),
    ]);
    const inventoryByProduct = new Map(
      inventory.map(row => [row.productId.toString(), row]),
    );
    const vendorById = new Map(
      vendors.map(vendor => [vendor._id.toString(), vendor]),
    );
    const aisleByCategory = new Map(
      categories.map(category => [category._id.toString(), category.aisleKey]),
    );

    const rows = products.map(product => {
      const vendor = vendorById.get(product.vendorId.toString());
      return {
        ...productView(
          product,
          { aisleKey: aisleByCategory.get(product.categoryId.toString()) },
          inventoryByProduct.get(product._id.toString()),
        ),
        store: vendor
          ? {
              id: vendor._id.toString(),
              slug: vendor.slug,
              storeName: vendor.storeName,
              distanceKm: null,
            }
          : undefined,
      };
    });
    response.json(paginated(rows, total, page, limit));
  });

  router.get('/products/:id', async (request, response) => {
    if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
      throw new HomeApiError(404, 'Product not found.');
    }
    const product = await models.Product.findOne({
      _id: request.params.id,
      isActive: true,
    })
      .lean()
      .exec();
    if (!product) throw new HomeApiError(404, 'Product not found.');

    const [vendor, category, inventory] = await Promise.all([
      models.Vendor.findOne({
        _id: product.vendorId,
        status: 'approved',
      })
        .lean()
        .exec(),
      models.Category.findById(product.categoryId).lean().exec(),
      models.Inventory.findOne({
        productId: product._id,
        vendorId: product.vendorId,
      })
        .lean()
        .exec(),
    ]);
    if (!vendor) throw new HomeApiError(404, 'Product not found.');

    response.json({
      ...productView(product, category, inventory),
      description: product.description ?? null,
      sku: product.sku,
      category: category
        ? {
            id: category._id.toString(),
            name: category.name,
            slug: category.slug,
            aisleKey: category.aisleKey,
          }
        : null,
      store: {
        id: vendor._id.toString(),
        slug: vendor.slug,
        storeName: vendor.storeName,
        isOpen: Boolean(vendor.isOpen),
        rating: vendor.rating ?? vendor.ratingAvg ?? 0,
      },
    });
  });

  router.get('/products/:id/reviews', async (request, response) => {
    if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
      throw new HomeApiError(404, 'Product not found.');
    }
    const product = await models.Product.findOne({
      _id: request.params.id,
      isActive: true,
    })
      .select('vendorId')
      .lean()
      .exec();
    if (!product) throw new HomeApiError(404, 'Product not found.');

    const approvedStore = await models.Vendor.exists({
      _id: product.vendorId,
      status: 'approved',
    }).exec();
    if (!approvedStore) throw new HomeApiError(404, 'Product not found.');

    const { page, limit, skip } = pagination(request.query);
    const filter = { productId: product._id, isHidden: false };
    const [reviews, total, ratingSummary] = await Promise.all([
      models.ProductReview.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      models.ProductReview.countDocuments(filter).exec(),
      models.ProductReview.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            average: { $avg: '$rating' },
          },
        },
      ]).exec(),
    ]);
    const reviewers = await auth.models.User.find({
      _id: { $in: reviews.map(review => review.customerId) },
    })
      .select('_id status')
      .lean()
      .exec();
    const reviewerStatus = new Map(
      reviewers.map(reviewer => [reviewer._id.toString(), reviewer.status]),
    );
    response.json({
      ...paginated(
        reviews.map(review => ({
          id: review._id.toString(),
          rating: review.rating,
          comment: review.comment ?? null,
          authorName:
            reviewerStatus.get(review.customerId.toString()) === 'suspended'
              ? 'A customer'
              : maskedName(review.authorName),
          createdAt: review.createdAt.toISOString(),
          editedAt: review.editedAt?.toISOString() ?? null,
          verifiedPurchase: true,
          images: [],
        })),
        total,
        page,
        limit,
      ),
      summary: {
        average: ratingSummary[0]
          ? Math.round(ratingSummary[0].average * 10) / 10
          : 0,
        count: total,
      },
    });
  });

  router.get('/stores/:id/reviews', async (request, response) => {
    if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
      throw new HomeApiError(404, 'Store not found.');
    }
    const vendor = await models.Vendor.findOne({
      _id: request.params.id,
      status: 'approved',
    })
      .select('_id')
      .lean()
      .exec();
    if (!vendor) throw new HomeApiError(404, 'Store not found.');

    const { page, limit, skip } = pagination(request.query);
    const filter = {
      vendorId: vendor._id,
      status: { $in: ['delivered', 'DELIVERED'] },
      'customerRating.store': { $gte: 1 },
    };
    const [orders, total, ratingSummary] = await Promise.all([
      models.Order.find(filter)
        .sort({ 'customerRating.at': -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      models.Order.countDocuments(filter).exec(),
      models.Order.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            average: { $avg: '$customerRating.store' },
          },
        },
      ]).exec(),
    ]);
    const customers = await auth.models.User.find({
      _id: { $in: orders.map(order => order.customerId) },
    })
      .select('_id name status')
      .lean()
      .exec();
    const nameByCustomer = new Map(
      customers.map(customer => [
        customer._id.toString(),
        customer.status === 'active' ? customer.name : undefined,
      ]),
    );
    response.json({
      ...paginated(
        orders.map(order => ({
          id: order._id.toString(),
          rating: order.customerRating.store,
          comment: order.customerRating.comment ?? null,
          authorName: maskedName(
            nameByCustomer.get(order.customerId.toString()),
          ),
          createdAt: (
            order.customerRating.at ??
            order.deliveredAt ??
            order.createdAt
          ).toISOString(),
          editedAt: null,
          verifiedPurchase: true,
          images: [],
        })),
        total,
        page,
        limit,
      ),
      summary: {
        average: ratingSummary[0]
          ? Math.round(ratingSummary[0].average * 10) / 10
          : 0,
        count: total,
      },
    });
  });

  router.get(
    '/wishlist',
    authenticate,
    requireCustomer,
    async (request, response) => {
      const savedItems = await models.WishlistItem.find({
        customerId: request.authUser._id,
      })
        .sort({ createdAt: -1, _id: -1 })
        .limit(MAX_WISHLIST_ITEMS)
        .lean()
        .exec();
      const productIds = savedItems.map(item => item.productId);
      const products = await models.Product.find({
        _id: { $in: productIds },
      })
        .lean()
        .exec();
      const productById = new Map(
        products.map(product => [product._id.toString(), product]),
      );
      const vendorIds = [
        ...new Set([
          ...savedItems.map(item => item.vendorId.toString()),
          ...products.map(product => product.vendorId.toString()),
        ]),
      ].map(id => new mongoose.Types.ObjectId(id));
      const [vendors, categories, inventory] = await Promise.all([
        models.Vendor.find({ _id: { $in: vendorIds } }).lean().exec(),
        models.Category.find({
          _id: { $in: products.map(product => product.categoryId) },
        })
          .select('aisleKey')
          .lean()
          .exec(),
        models.Inventory.find({ productId: { $in: productIds } })
          .lean()
          .exec(),
      ]);
      const vendorsById = new Map(
        vendors.map(vendor => [vendor._id.toString(), vendor]),
      );
      const categoryById = new Map(
        categories.map(category => [category._id.toString(), category]),
      );
      const inventoryByProduct = new Map(
        inventory.map(row => [row.productId.toString(), row]),
      );

      response.json(
        savedItems.map(savedItem => {
          const product = productById.get(savedItem.productId.toString());
          const vendor = product
            ? vendorsById.get(product.vendorId.toString())
            : vendorsById.get(savedItem.vendorId.toString());
          const unavailableReason = !product
            ? 'deleted'
            : !product.isActive
              ? 'inactive'
              : vendor?.status !== 'approved'
                ? 'store_unavailable'
                : null;
          const category = product
            ? categoryById.get(product.categoryId.toString())
            : null;
          const inventoryRow = product
            ? inventoryByProduct.get(product._id.toString())
            : null;
          return {
            id: savedItem._id.toString(),
            productId: savedItem.productId.toString(),
            addedAt: savedItem.createdAt.toISOString(),
            name: product?.name ?? savedItem.name,
            image: product?.images?.[0] ?? savedItem.image ?? null,
            available: unavailableReason === null,
            unavailableReason,
            product: product
              ? {
                  ...productView(product, category, inventoryRow),
                  isActive: Boolean(product.isActive),
                }
              : null,
            store: vendor
              ? {
                  id: vendor._id.toString(),
                  slug: vendor.slug,
                  storeName: vendor.storeName,
                  isOpen: Boolean(vendor.isOpen),
                }
              : null,
          };
        }),
      );
    },
  );

  router.post(
    '/wishlist/:productId',
    authenticate,
    requireCustomer,
    async (request, response) => {
      if (!mongoose.Types.ObjectId.isValid(request.params.productId)) {
        throw new HomeApiError(404, 'Product not found.');
      }
      const productId = new mongoose.Types.ObjectId(request.params.productId);
      const existing = await models.WishlistItem.exists({
        customerId: request.authUser._id,
        productId,
      }).exec();
      if (existing) {
        response.json({ productId: productId.toString(), saved: true });
        return;
      }
      const product = await models.Product.findOne({
        _id: productId,
        isActive: true,
      })
        .select('_id vendorId name images')
        .lean()
        .exec();
      if (!product) throw new HomeApiError(404, 'Product not found.');
      const vendor = await models.Vendor.findOne({
        _id: product.vendorId,
        status: 'approved',
      })
        .select('_id')
        .lean()
        .exec();
      if (!vendor) throw new HomeApiError(404, 'Product not found.');

      const count = await models.WishlistItem.countDocuments({
        customerId: request.authUser._id,
      }).exec();
      if (count >= MAX_WISHLIST_ITEMS) {
        throw new HomeApiError(
          409,
          `A wishlist can contain at most ${MAX_WISHLIST_ITEMS} products.`,
        );
      }
      try {
        await models.WishlistItem.create({
          customerId: request.authUser._id,
          productId: product._id,
          vendorId: product.vendorId,
          name: product.name,
          image: product.images?.[0] ?? null,
        });
      } catch (error) {
        if (error?.code !== 11000) throw error;
      }
      response.json({ productId: product._id.toString(), saved: true });
    },
  );

  router.delete(
    '/wishlist/:productId',
    authenticate,
    requireCustomer,
    async (request, response) => {
      if (!mongoose.Types.ObjectId.isValid(request.params.productId)) {
        throw new HomeApiError(404, 'Product not found.');
      }
      const productId = new mongoose.Types.ObjectId(request.params.productId);
      await models.WishlistItem.deleteOne({
        customerId: request.authUser._id,
        productId,
      }).exec();
      response.json({ productId: productId.toString(), saved: false });
    },
  );

  router.get('/stores/:id/categories', async (request, response) => {
    if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
      throw new HomeApiError(404, 'Store not found.');
    }
    const vendorId = new mongoose.Types.ObjectId(request.params.id);
    const vendor = await models.Vendor.findOne({
      _id: vendorId,
      status: 'approved',
    })
      .select('_id')
      .lean()
      .exec();
    if (!vendor) throw new HomeApiError(404, 'Store not found.');

    const categories = await models.Category.find({
      isActive: true,
      $or: [{ vendorId }, { vendorId: null }],
    })
      .sort({ sortOrder: 1, name: 1 })
      .lean()
      .exec();
    const productCounts = await models.Product.aggregate([
      { $match: { vendorId, isActive: true } },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]).exec();
    const countByCategory = new Map(
      productCounts.map(row => [row._id.toString(), row.count]),
    );
    const groups = new Map();
    for (const category of categories) {
      const productCount = countByCategory.get(category._id.toString()) ?? 0;
      if (productCount === 0) continue;
      const group = groups.get(category.aisleKey) ?? {
        aisleKey: category.aisleKey,
        categories: [],
        productCount: 0,
      };
      group.categories.push({
        id: category._id.toString(),
        name: category.name,
        slug: category.slug,
        imageUrl: category.imageUrl ?? null,
        sortOrder: category.sortOrder ?? 0,
        productCount,
      });
      group.productCount += productCount;
      groups.set(category.aisleKey, group);
    }
    response.json(
      [...groups.values()].sort((left, right) => {
        const leftOrder = AISLE_ORDER.indexOf(left.aisleKey);
        const rightOrder = AISLE_ORDER.indexOf(right.aisleKey);
        return (
          (leftOrder < 0 ? 99 : leftOrder) - (rightOrder < 0 ? 99 : rightOrder)
        );
      }),
    );
  });

  router.get(
    '/addresses',
    authenticate,
    requireCustomer,
    async (request, response) => {
      const addresses = await models.Address.find({
        customerId: request.authUser._id,
      })
        .sort({ isDefault: -1, createdAt: -1 })
        .lean()
        .exec();
      response.json(
        addresses.map(address => {
          const location = locationView(address.location);
          return {
            id: address._id.toString(),
            label: address.label,
            line1: address.line1,
            line2: address.line2 ?? null,
            city: address.city,
            state: address.state ?? null,
            pincode: address.pincode,
            location,
            lat: location?.lat,
            lng: location?.lng,
            phone: address.phone,
            isDefault: address.isDefault,
          };
        }),
      );
    },
  );

  router.patch(
    '/addresses/:id',
    authenticate,
    requireCustomer,
    async (request, response) => {
      if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
        throw new HomeApiError(404, 'Address not found.');
      }
      const keys = Object.keys(request.body ?? {});
      if (
        keys.length !== 1 ||
        keys[0] !== 'isDefault' ||
        request.body.isDefault !== true
      ) {
        throw new HomeApiError(
          400,
          'Only setting an address as the default is supported.',
        );
      }
      const addressId = new mongoose.Types.ObjectId(request.params.id);
      const ownedAddress = await models.Address.findOne({
        _id: addressId,
        customerId: request.authUser._id,
      })
        .select('_id')
        .lean()
        .exec();
      if (!ownedAddress) throw new HomeApiError(404, 'Address not found.');

      const session = await models.Address.db.startSession();
      try {
        await session.withTransaction(async () => {
          await models.Address.updateMany(
            { customerId: request.authUser._id },
            { $set: { isDefault: false } },
            { session },
          ).exec();
          const selected = await models.Address.updateOne(
            { _id: addressId, customerId: request.authUser._id },
            { $set: { isDefault: true } },
            { session },
          ).exec();
          if (selected.matchedCount !== 1)
            throw new HomeApiError(404, 'Address not found.');
        });
      } finally {
        await session.endSession();
      }
      const address = await models.Address.findOne({
        _id: addressId,
        customerId: request.authUser._id,
      })
        .lean()
        .exec();
      if (!address) throw new HomeApiError(404, 'Address not found.');
      response.json({
        id: address._id.toString(),
        label: address.label,
        line1: address.line1,
        line2: address.line2 ?? null,
        city: address.city,
        state: address.state ?? null,
        pincode: address.pincode,
        lat: address.location.coordinates[1],
        lng: address.location.coordinates[0],
        phone: address.phone,
        isDefault: address.isDefault,
      });
    },
  );

  router.get(
    '/orders',
    authenticate,
    requireCustomer,
    async (request, response) => {
      const { page, limit, skip } = pagination(request.query);
      const filter = { customerId: request.authUser._id };
      const statuses = parseOrderStatuses(request.query);
      if (statuses.length > 0) filter.status = { $in: statuses };
      const [orders, total] = await Promise.all([
        models.Order.find(filter)
          .sort({ placedAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean()
          .exec(),
        models.Order.countDocuments(filter).exec(),
      ]);
      const vendorIds = [
        ...new Set(orders.map(order => order.vendorId.toString())),
      ].map(id => new mongoose.Types.ObjectId(id));
      const vendors = await models.Vendor.find({ _id: { $in: vendorIds } })
        .select('storeName slug')
        .lean()
        .exec();
      const vendorById = new Map(
        vendors.map(vendor => [vendor._id.toString(), vendor]),
      );
      response.json(
        paginated(
          orders.map(order =>
            orderSummary(order, vendorById.get(order.vendorId.toString())),
          ),
          total,
          page,
          limit,
        ),
      );
    },
  );

  router.get(
    '/orders/:id',
    authenticate,
    requireCustomer,
    async (request, response) => {
      if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
        throw new HomeApiError(404, 'Order not found.');
      }
      const order = await models.Order.findOne({
        _id: request.params.id,
        customerId: request.authUser._id,
      })
        .lean()
        .exec();
      if (!order) throw new HomeApiError(404, 'Order not found.');
      const vendor = await models.Vendor.findById(order.vendorId)
        .select('storeName slug')
        .lean()
        .exec();
      response.json(orderDetailView(order, vendor));
    },
  );

  router.get(
    '/orders/:id/track',
    authenticate,
    requireCustomer,
    async (request, response) => {
      if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
        throw new HomeApiError(404, 'Order not found.');
      }
      const order = await models.Order.findOne({
        _id: request.params.id,
        customerId: request.authUser._id,
      })
        .lean()
        .exec();
      if (!order) throw new HomeApiError(404, 'Order not found.');
      const vendor = await models.Vendor.findById(order.vendorId)
        .select('storeName location')
        .lean()
        .exec();
      const address = order.address;
      response.json({
        orderId: order._id.toString(),
        orderNo: order.orderNo,
        status: order.status,
        eta: null,
        vendor: vendor
          ? {
              id: vendor._id.toString(),
              name: vendor.storeName,
              location: locationView(vendor.location),
            }
          : null,
        drop: address
          ? {
              location: locationView(address.location),
              line1: address.line1,
              city: address.city,
              pincode: address.pincode,
            }
          : null,
        rider: null,
        statusHistory: statusHistoryView(order),
      });
    },
  );

  router.post(
    '/orders/:id/rating',
    authenticate,
    requireCustomer,
    async (request, response) => {
      if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
        throw new HomeApiError(404, 'Order not found.');
      }
      const body = request.body ?? {};
      if (
        Object.keys(body).some(
          key => !['storeRating', 'riderRating', 'comment'].includes(key),
        ) ||
        !Number.isInteger(body.storeRating) ||
        body.storeRating < 1 ||
        body.storeRating > 5
      ) {
        throw new HomeApiError(400, 'A storeRating between 1 and 5 is required.');
      }
      if (body.riderRating != null) {
        throw new HomeApiError(
          400,
          'Rider ratings are not supported by this delivery service.',
        );
      }
      if (
        body.comment != null &&
        (typeof body.comment !== 'string' || body.comment.length > 500)
      ) {
        throw new HomeApiError(
          400,
          'comment must be a string of 500 characters or fewer.',
        );
      }

      const orderId = new mongoose.Types.ObjectId(request.params.id);
      const order = await models.Order.findOne({
        _id: orderId,
        customerId: request.authUser._id,
      })
        .lean()
        .exec();
      if (!order) throw new HomeApiError(404, 'Order not found.');
      if (!isDelivered(order.status)) {
        throw new HomeApiError(409, 'Only delivered orders can be rated.');
      }
      if (order.customerRating) {
        throw new HomeApiError(409, 'This order has already been rated.');
      }
      const deliveredAt = order.deliveredAt ?? order.createdAt ?? order.placedAt;
      if (
        !deliveredAt ||
        Date.now() - new Date(deliveredAt).getTime() > ORDER_RATING_WINDOW_MS
      ) {
        throw new HomeApiError(409, 'The order rating period has expired.');
      }

      const at = new Date();
      const comment =
        typeof body.comment === 'string' ? body.comment.trim() || null : null;
      const session = await models.Order.db.startSession();
      try {
        await session.withTransaction(async () => {
          const updated = await models.Order.updateOne(
            {
              _id: orderId,
              customerId: request.authUser._id,
              status: { $in: ['delivered', 'DELIVERED'] },
              customerRating: null,
            },
            {
              $set: {
                customerRating: {
                  store: body.storeRating,
                  rider: null,
                  comment,
                  at,
                },
              },
            },
            { session },
          ).exec();
          if (updated.matchedCount !== 1) {
            throw new HomeApiError(409, 'This order has already been rated.');
          }

          const vendor = await models.Vendor.findById(order.vendorId)
            .session(session)
            .exec();
          if (!vendor) throw new HomeApiError(404, 'Store not found.');
          const previousCount = vendor.ratingCount ?? 0;
          const previousSum =
            vendor.ratingSum ??
            previousCount * (vendor.rating ?? vendor.ratingAvg ?? 0);
          vendor.ratingSum = previousSum + body.storeRating;
          vendor.ratingCount = previousCount + 1;
          vendor.rating =
            Math.round((vendor.ratingSum / vendor.ratingCount) * 10) / 10;
          vendor.ratingAvg = vendor.rating;
          await vendor.save({ session });
        });
      } finally {
        await session.endSession();
      }

      response.json({
        storeRating: body.storeRating,
        riderRating: null,
        comment,
        at: at.toISOString(),
      });
    },
  );

  router.get(
    '/orders/:id/reorder-preview',
    authenticate,
    requireCustomer,
    async (request, response) => {
      if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
        throw new HomeApiError(404, 'Order not found.');
      }
      const order = await models.Order.findOne({
        _id: request.params.id,
        customerId: request.authUser._id,
      })
        .lean()
        .exec();
      if (!order) throw new HomeApiError(404, 'Order not found.');
      if (String(order.status).toLowerCase() !== 'delivered') {
        throw new HomeApiError(
          409,
          'Only delivered orders can be ordered again.',
        );
      }

      const vendor = await models.Vendor.findById(order.vendorId)
        .select('storeName slug status isOpen')
        .lean()
        .exec();
      const storeAvailable = vendor?.status === 'approved' && vendor.isOpen;
      const grouped = new Map();
      for (const item of order.items) {
        if (item.fulfilled === false) continue;
        const productId = item.productId.toString();
        const previous = grouped.get(productId);
        if (previous) previous.orderedQty += item.qty;
        else grouped.set(productId, { ...item, orderedQty: item.qty });
      }
      const productIds = [...grouped.keys()].map(
        id => new mongoose.Types.ObjectId(id),
      );
      const liveProducts = storeAvailable
        ? await models.Product.find({
            _id: { $in: productIds },
            vendorId: order.vendorId,
            isActive: true,
          })
            .lean()
            .exec()
        : [];
      const liveById = new Map(
        liveProducts.map(product => [product._id.toString(), product]),
      );
      const inventory = await models.Inventory.find({
        productId: { $in: liveProducts.map(product => product._id) },
      })
        .lean()
        .exec();
      const inventoryByProduct = new Map(
        inventory.map(row => [row.productId.toString(), row]),
      );
      const lines = [...grouped.entries()].map(([productId, item]) => {
        const liveProduct = liveById.get(productId);
        const currentInventory = inventoryByProduct.get(productId);
        const quantity = liveProduct ? availableQuantity(currentInventory) : 0;
        const addableQty = Math.min(item.orderedQty, quantity, MAX_REORDER_QTY);
        return {
          productId,
          name: item.name,
          image: item.image ?? null,
          unit: item.unit ?? 'piece',
          orderedQty: item.orderedQty,
          availableQty: quantity,
          addableQty,
          available: addableQty > 0,
          product: liveProduct
            ? {
                id: liveProduct._id.toString(),
                price: liveProduct.price,
                mrp: liveProduct.mrp,
                images: liveProduct.images ?? [],
              }
            : null,
        };
      });
      response.json({
        orderId: order._id.toString(),
        orderNo: order.orderNo,
        store: vendor
          ? {
              id: vendor._id.toString(),
              storeName: vendor.storeName,
              slug: vendor.slug,
              isOpen: Boolean(vendor.isOpen && vendor.status === 'approved'),
            }
          : null,
        lines,
        addableCount: lines.filter(line => line.available).length,
      });
    },
  );

  router.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    const status =
      error instanceof AuthError || error instanceof HomeApiError
        ? error.status
        : 500;
    if (status >= 500) console.error('Home API request failed:', error);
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

module.exports = { createHomeRouter };
