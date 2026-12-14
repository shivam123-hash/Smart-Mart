const crypto = require('node:crypto');
const express = require('express');
const mongoose = require('mongoose');
const { AuthError, AuthService } = require('../auth/authService');
const { createAuthenticate } = require('../auth/authRoutes');

const CURRENCY = 'INR';
const MAX_CART_LINES = 50;
const MAX_QTY_PER_LINE = 20;
const MAX_PARKED_CARTS = 10;
const PAYMENT_HOLD_MS = 15 * 60 * 1000;
const DELIVERY_FEE_PAISE = 2000;
const FREE_DELIVERY_THRESHOLD_PAISE = 29900;
const TAX_RATE_PERCENT = 5;
const COUPONS = Object.freeze({
  SAVE10: { kind: 'fixed', value: 1000, minimum: 19900 },
  FRESH15: { kind: 'percentage', value: 15, cap: 5000, minimum: 29900 },
});

class CommerceApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'CommerceApiError';
    this.status = status;
  }
}

function assertBody(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new CommerceApiError(400, 'Request body must be an object.');
  }
  if (Object.keys(body).some(key => !allowed.includes(key))) {
    throw new CommerceApiError(400, 'Request contains unsupported fields.');
  }
}

function objectId(value, label) {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new CommerceApiError(400, `${label} is invalid.`);
  }
  return new mongoose.Types.ObjectId(value);
}

function isDuplicateKey(error) {
  return error?.code === 11000;
}

function availableQuantity(inventory) {
  return Math.max(0, (inventory?.stock ?? 0) - (inventory?.reserved ?? 0));
}

function emptyPricing() {
  return { itemsSubtotal: 0, deliveryFee: 0, taxes: 0, grandTotal: 0 };
}

function priceBasket(lines, couponCode) {
  const itemsSubtotal = lines.reduce(
    (sum, line) => sum + line.currentPrice * line.qty,
    0,
  );
  const normalizedCode = typeof couponCode === 'string'
    ? couponCode.trim().toUpperCase()
    : '';
  let coupon = null;
  let couponProblem = null;
  let discount = 0;

  if (normalizedCode) {
    const rule = COUPONS[normalizedCode];
    if (!rule) {
      couponProblem = {
        code: 'INVALID_COUPON',
        message: 'The coupon code is invalid.',
      };
    } else if (itemsSubtotal < rule.minimum) {
      couponProblem = {
        code: 'MINIMUM_SPEND',
        message: `Add ₹${((rule.minimum - itemsSubtotal) / 100).toFixed(2)} more to use ${normalizedCode}.`,
      };
    } else {
      discount =
        rule.kind === 'fixed'
          ? Math.min(rule.value, itemsSubtotal)
          : Math.min(
              Math.floor((itemsSubtotal * rule.value) / 100),
              rule.cap,
              itemsSubtotal,
            );
      coupon = { code: normalizedCode, discount };
    }
  }

  const payableGoods = itemsSubtotal - discount;
  const deliveryFee =
    payableGoods >= FREE_DELIVERY_THRESHOLD_PAISE ? 0 : DELIVERY_FEE_PAISE;
  const taxes = Math.round((payableGoods * TAX_RATE_PERCENT) / 100);
  return {
    coupon,
    couponProblem,
    pricing: {
      itemsSubtotal,
      discount,
      deliveryFee,
      taxes,
      grandTotal: payableGoods + deliveryFee + taxes,
    },
  };
}

function distanceKm(from, to) {
  const [fromLng, fromLat] = from?.coordinates ?? [];
  const [toLng, toLat] = to?.coordinates ?? [];
  if (![fromLng, fromLat, toLng, toLat].every(Number.isFinite)) return null;
  const radians = degrees => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(toLat - fromLat);
  const longitudeDelta = radians(toLng - fromLng);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(fromLat)) *
      Math.cos(radians(toLat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function deliveryOtp(orderId, secret) {
  const value = crypto
    .createHmac('sha256', secret)
    .update(orderId.toString())
    .digest()
    .readUInt32BE(0) % 10000;
  return String(value).padStart(4, '0');
}

function otpHash(otp) {
  return crypto.createHash('sha256').update(otp).digest('hex');
}

function constantTimeHexEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  return (
    leftBuffer.length === 32 &&
    rightBuffer.length === 32 &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function paymentSignature({ providerOrderId, providerPaymentId, signature, keySecret }) {
  if (
    typeof providerOrderId !== 'string' ||
    typeof providerPaymentId !== 'string' ||
    typeof signature !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${providerOrderId}|${providerPaymentId}`)
    .digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

async function cartLines(models, cart, session) {
  if (!cart || cart.items.length === 0) return [];
  const productIds = cart.items.map(item => item.productId);
  const [products, inventory, vendor] = await Promise.all([
    models.Product.find({ _id: { $in: productIds } })
      .select('name images price unit unitValue isActive vendorId')
      .session(session ?? null)
      .lean()
      .exec(),
    models.Inventory.find({ productId: { $in: productIds } })
      .select('productId stock reserved')
      .session(session ?? null)
      .lean()
      .exec(),
    models.Vendor.findById(cart.vendorId)
      .select('status')
      .session(session ?? null)
      .lean()
      .exec(),
  ]);
  const productById = new Map(
    products.map(product => [product._id.toString(), product]),
  );
  const inventoryById = new Map(
    inventory.map(row => [row.productId.toString(), row]),
  );

  return cart.items.map(item => {
    const id = item.productId.toString();
    const product = productById.get(id);
    const stock = inventoryById.get(id);
    const availableQty = availableQuantity(stock);
    const isAvailable =
      product?.isActive &&
      product.vendorId.equals(cart.vendorId) &&
      vendor?.status === 'approved';
    const currentPrice = isAvailable ? product.price : item.price;
    const flags = [];
    if (!isAvailable) {
      flags.push('unavailable', 'out_of_stock');
    } else {
      if (currentPrice !== item.price) flags.push('price_changed');
      if (availableQty === 0) flags.push('out_of_stock');
      else if (availableQty < item.qty) flags.push('reduced_qty');
    }
    return {
      productId: id,
      name: isAvailable ? product.name : item.name,
      image: (isAvailable ? product.images?.[0] : null) ?? item.image ?? null,
      price: item.price,
      currentPrice,
      qty: item.qty,
      lineTotal: currentPrice * item.qty,
      availableQty: isAvailable ? availableQty : 0,
      flags,
      unit: isAvailable ? product.unit : null,
      unitValue: isAvailable ? product.unitValue : null,
    };
  });
}

async function parkedCartSummaries(models, customerId, excludeId) {
  const parked = await models.Cart.find({
    customerId,
    status: 'parked',
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .sort({ updatedAt: -1 })
    .limit(MAX_PARKED_CARTS)
    .lean()
    .exec();
  if (parked.length === 0) return [];
  const vendors = await models.Vendor.find({
    _id: { $in: parked.map(cart => cart.vendorId) },
  })
    .select('storeName')
    .lean()
    .exec();
  const vendorNames = new Map(
    vendors.map(vendor => [vendor._id.toString(), vendor.storeName]),
  );
  return parked.map(cart => ({
    id: cart._id.toString(),
    vendorId: cart.vendorId.toString(),
    storeName: vendorNames.get(cart.vendorId.toString()) ?? 'Store',
    itemCount: cart.items.reduce((sum, item) => sum + item.qty, 0),
    updatedAt: cart.updatedAt.toISOString(),
  }));
}

async function renderCart(models, customerId, cart) {
  const [parkedCarts, lines] = await Promise.all([
    parkedCartSummaries(models, customerId, cart?._id),
    cartLines(models, cart),
  ]);
  if (!cart) {
    return {
      id: null,
      vendorId: null,
      store: null,
      status: null,
      items: [],
      itemCount: 0,
      pricing: emptyPricing(),
      hasIssues: false,
      parkedCarts,
    };
  }
  const [vendor, priced] = await Promise.all([
    models.Vendor.findById(cart.vendorId)
      .select('slug storeName isOpen')
      .lean()
      .exec(),
    Promise.resolve(
      priceBasket(
        lines
          .filter(line => !line.flags.includes('unavailable'))
          .map(line => ({
            currentPrice: line.currentPrice,
            qty: line.qty,
          })),
        null,
      ),
    ),
  ]);
  return {
    id: cart._id.toString(),
    vendorId: cart.vendorId.toString(),
    store: vendor
      ? {
          id: vendor._id.toString(),
          slug: vendor.slug,
          storeName: vendor.storeName,
          isOpen: Boolean(vendor.isOpen),
        }
      : null,
    status: cart.status,
    items: lines.map(({ unit, unitValue, ...line }) => line),
    itemCount: lines.reduce((sum, line) => sum + line.qty, 0),
    pricing: priced.pricing,
    hasIssues: lines.some(line => line.flags.length > 0),
    parkedCarts,
  };
}

async function activeCart(models, customerId, vendorId, session) {
  const cart = await models.Cart.findOne({
    customerId,
    vendorId,
    status: 'active',
  })
    .session(session ?? null)
    .exec();
  if (!cart || cart.items.length === 0) {
    throw new CommerceApiError(409, 'Your cart for this store is empty.');
  }
  return cart;
}

async function ownedAddress(models, customerId, addressId, session) {
  return models.Address.findOne({ _id: addressId, customerId })
    .session(session ?? null)
    .lean()
    .exec();
}

async function checkoutQuote(models, input, session, providerConfigured) {
  const { customerId } = input;
  const vendorId = objectId(input.vendorId, 'vendorId');
  const vendor = await models.Vendor.findOne({
    _id: vendorId,
    status: 'approved',
  })
    .session(session ?? null)
    .lean()
    .exec();
  if (!vendor) throw new CommerceApiError(404, 'Store not found.');
  const cart = await activeCart(models, customerId, vendorId, session);
  const lines = await cartLines(models, cart, session);
  const issues = [];

  for (const line of lines) {
    if (line.flags.includes('unavailable')) {
      issues.push({
        code: 'UNAVAILABLE',
        productId: line.productId,
        message: `${line.name} is no longer sold here.`,
      });
    } else if (line.flags.includes('out_of_stock')) {
      issues.push({
        code: 'OUT_OF_STOCK',
        productId: line.productId,
        message: `${line.name} is out of stock.`,
      });
    } else if (line.flags.includes('reduced_qty')) {
      issues.push({
        code: 'REDUCED_QTY',
        productId: line.productId,
        message: `Only ${line.availableQty} × ${line.name} left.`,
      });
    }
    if (line.flags.includes('price_changed')) {
      issues.push({
        code: 'PRICE_CHANGED',
        productId: line.productId,
        message: `The price of ${line.name} has changed.`,
      });
    }
  }

  if (!vendor.isOpen) {
    issues.push({ code: 'STORE_CLOSED', message: 'This store is closed right now.' });
  }

  let address = null;
  let distance = null;
  let serviceable = false;
  if (input.addressId) {
    const addressId = objectId(input.addressId, 'addressId');
    address = await ownedAddress(models, customerId, addressId, session);
    if (!address) throw new CommerceApiError(404, 'Delivery address not found.');
    distance = distanceKm(vendor.location, address.location);
    serviceable =
      distance !== null &&
      distance <= (vendor.serviceRadiusKm ?? 5);
    if (!serviceable) {
      issues.push({
        code: 'OUT_OF_SERVICE_AREA',
        message: `This store does not deliver to the selected address.`,
      });
    }
  } else {
    issues.push({ code: 'NO_ADDRESS', message: 'Choose a delivery address.' });
  }

  const basket = priceBasket(
    lines
      .filter(line => !line.flags.includes('unavailable'))
      .map(line => ({
        currentPrice: line.currentPrice,
        qty: line.qty,
      })),
    input.couponCode,
  );
  if (basket.couponProblem) {
    issues.push({ code: 'COUPON', message: basket.couponProblem.message });
  }

  const cod = vendor.codEnabled
    ? { available: true, reason: null }
    : {
        available: false,
        reason: 'This store does not accept cash on delivery.',
      };
  const online = providerConfigured
    ? { available: true, reason: null }
    : {
        available: false,
        reason: 'Online payment is not available yet. Choose cash on delivery.',
      };
  if (input.paymentMethod === 'cod' && !cod.available) {
    issues.push({ code: 'COD_UNAVAILABLE', message: cod.reason });
  }
  if (input.paymentMethod === 'online' && !online.available) {
    issues.push({ code: 'PAYMENT_UNAVAILABLE', message: online.reason });
  }

  return {
    vendorId: vendor._id.toString(),
    store: {
      id: vendor._id.toString(),
      storeName: vendor.storeName,
      slug: vendor.slug,
      isOpen: Boolean(vendor.isOpen),
    },
    items: lines.map(({ unit, unitValue, ...line }) => line),
    pricing: basket.pricing,
    coupon: basket.coupon,
    couponProblem: basket.couponProblem,
    address: address
      ? {
          id: address._id.toString(),
          label: address.label,
          line1: address.line1,
          line2: address.line2 ?? null,
          city: address.city,
          state: address.state ?? null,
          pincode: address.pincode,
          phone: address.phone,
          location: {
            lat: address.location.coordinates[1],
            lng: address.location.coordinates[0],
          },
        }
      : null,
    delivery: {
      serviceable,
      distanceKm: distance,
      radiusKm: vendor.serviceRadiusKm ?? 5,
    },
    payment: { cod, online },
    issues,
    checkoutReady: issues.length === 0,
    _vendor: vendor,
    _cart: cart,
    _address: address,
    _lines: lines,
  };
}

function publicQuote(quote) {
  const { _vendor, _cart, _address, _lines, ...response } = quote;
  return response;
}

function orderResponse(order, keyId, otpSecret) {
  const isCod = order.payment.method === 'cod';
  return {
    order: {
      id: order._id.toString(),
      orderNo: order.orderNo,
      status: order.status,
    },
    deliveryOtp: deliveryOtp(order._id, otpSecret),
    payment: {
      method: order.payment.method,
      status: order.payment.status,
      next: isCod ? 'pay_on_delivery' : 'gateway',
    },
    gatewayOrder:
      isCod || !order.payment.providerOrderId
        ? null
        : {
            providerOrderId: order.payment.providerOrderId,
            amount: order.payment.amount,
            currency: CURRENCY,
            keyId,
          },
  };
}

function createCartCheckoutRouter({ auth, models, razorpay, keyId, keySecret }) {
  const router = express.Router();
  const authService = new AuthService({ models: auth.models, config: auth.config });
  const authenticate = createAuthenticate(authService);
  const providerConfigured =
    Boolean(razorpay) &&
    typeof keyId === 'string' &&
    keyId.length > 0 &&
    typeof keySecret === 'string' &&
    keySecret.length > 0;
  const otpSecret = auth.config.jwtAccessSecret;

  function requireCustomer(request, _response, next) {
    if (request.authUser.role !== 'customer') {
      next(new AuthError(403, 'This endpoint is available to customer accounts only.'));
      return;
    }
    next();
  }

  router.get('/cart', authenticate, requireCustomer, async (request, response) => {
    const customerId = request.authUser._id;
    let cart;
    if (request.query.vendorId !== undefined) {
      const vendorId = objectId(request.query.vendorId, 'vendorId');
      cart = await models.Cart.findOne({
        customerId,
        vendorId,
        status: { $in: ['active', 'parked'] },
      })
        .sort({ updatedAt: -1 })
        .exec();
    } else {
      cart = await models.Cart.findOne({ customerId, status: 'active' }).exec();
    }
    response.json(await renderCart(models, customerId, cart));
  });

  router.post(
    '/cart/items',
    authenticate,
    requireCustomer,
    async (request, response) => {
      assertBody(request.body, ['vendorId', 'productId', 'qty']);
      const vendorId = objectId(request.body.vendorId, 'vendorId');
      const productId = objectId(request.body.productId, 'productId');
      const qty = request.body.qty ?? 1;
      if (!Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
        throw new CommerceApiError(
          400,
          `qty must be an integer between 1 and ${MAX_QTY_PER_LINE}.`,
        );
      }
      const [vendor, product] = await Promise.all([
        models.Vendor.findOne({ _id: vendorId, status: 'approved' })
          .select('_id')
          .lean()
          .exec(),
        models.Product.findOne({
          _id: productId,
          vendorId,
          isActive: true,
        })
          .select('_id name images price')
          .lean()
          .exec(),
      ]);
      if (!vendor) throw new CommerceApiError(404, 'Store not found.');
      if (!product) throw new CommerceApiError(404, 'Product not found.');

      const session = await models.Cart.db.startSession();
      let parked = null;
      try {
        await session.withTransaction(async () => {
          const current = await models.Cart.findOne({
            customerId: request.authUser._id,
            status: 'active',
          })
            .session(session)
            .exec();
          if (current && !current.vendorId.equals(vendorId)) {
            current.status = 'parked';
            await current.save({ session });
            const previousVendor = await models.Vendor.findById(current.vendorId)
              .select('storeName')
              .session(session)
              .lean()
              .exec();
            parked = {
              id: current._id.toString(),
              vendorId: current.vendorId.toString(),
              storeName: previousVendor?.storeName ?? 'Store',
              itemCount: current.items.reduce((sum, item) => sum + item.qty, 0),
              updatedAt: current.updatedAt.toISOString(),
            };
          }

          let cart = current?.vendorId.equals(vendorId) ? current : null;
          if (!cart) {
            cart = await models.Cart.findOne({
              customerId: request.authUser._id,
              vendorId,
              status: 'parked',
            })
              .sort({ updatedAt: -1 })
              .session(session)
              .exec();
            if (cart) {
              cart.status = 'active';
            } else {
              [cart] = await models.Cart.create(
                [
                  {
                    customerId: request.authUser._id,
                    vendorId,
                    items: [],
                    status: 'active',
                  },
                ],
                { session },
              );
            }
          }

          const line = cart.items.find(item => item.productId.equals(productId));
          const nextQty = (line?.qty ?? 0) + qty;
          if (nextQty > MAX_QTY_PER_LINE) {
            throw new CommerceApiError(
              400,
              `At most ${MAX_QTY_PER_LINE} of one product may be ordered.`,
            );
          }
          if (!line && cart.items.length >= MAX_CART_LINES) {
            throw new CommerceApiError(
              400,
              `A cart may contain at most ${MAX_CART_LINES} different products.`,
            );
          }
          const stock = await models.Inventory.findOne({
            vendorId,
            productId,
          })
            .session(session)
            .lean()
            .exec();
          if (availableQuantity(stock) < nextQty) {
            throw new CommerceApiError(
              409,
              stock && availableQuantity(stock) > 0
                ? `Only ${availableQuantity(stock)} left.`
                : 'This product is out of stock.',
            );
          }
          if (line) {
            line.qty = nextQty;
            line.price = product.price;
            line.name = product.name;
            line.image = product.images?.[0] ?? null;
          } else {
            cart.items.push({
              productId,
              name: product.name,
              image: product.images?.[0] ?? null,
              price: product.price,
              qty,
            });
          }
          await cart.save({ session });
        });
      } catch (error) {
        if (isDuplicateKey(error)) {
          throw new CommerceApiError(
            409,
            'The cart changed while the item was being added. Please retry.',
          );
        }
        throw error;
      } finally {
        await session.endSession();
      }

      const cart = await models.Cart.findOne({
        customerId: request.authUser._id,
        vendorId,
        status: 'active',
      }).exec();
      response.json({
        cart: await renderCart(models, request.authUser._id, cart),
        parked,
      });
    },
  );

  router.patch(
    '/cart/items/:productId',
    authenticate,
    requireCustomer,
    async (request, response) => {
      assertBody(request.body, ['qty']);
      const productId = objectId(request.params.productId, 'productId');
      const qty = request.body.qty;
      if (!Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
        throw new CommerceApiError(
          400,
          `qty must be an integer between 1 and ${MAX_QTY_PER_LINE}.`,
        );
      }
      const cart = await models.Cart.findOne({
        customerId: request.authUser._id,
        status: 'active',
      }).exec();
      const line = cart?.items.find(item => item.productId.equals(productId));
      if (!cart || !line) throw new CommerceApiError(404, 'Cart item not found.');
      const stock = await models.Inventory.findOne({ productId })
        .lean()
        .exec();
      if (availableQuantity(stock) < qty) {
        throw new CommerceApiError(
          409,
          stock && availableQuantity(stock) > 0
            ? `Only ${availableQuantity(stock)} left.`
            : 'This product is out of stock.',
        );
      }
      line.qty = qty;
      await cart.save();
      response.json(await renderCart(models, request.authUser._id, cart));
    },
  );

  router.delete(
    '/cart/items/:productId',
    authenticate,
    requireCustomer,
    async (request, response) => {
      const productId = objectId(request.params.productId, 'productId');
      const cart = await models.Cart.findOne({
        customerId: request.authUser._id,
        status: 'active',
      }).exec();
      if (!cart) throw new CommerceApiError(404, 'Cart item not found.');
      const items = cart.items.filter(item => !item.productId.equals(productId));
      if (items.length === cart.items.length) {
        throw new CommerceApiError(404, 'Cart item not found.');
      }
      if (items.length === 0) {
        await models.Cart.deleteOne({ _id: cart._id }).exec();
        response.json(await renderCart(models, request.authUser._id, null));
        return;
      }
      cart.items = items;
      await cart.save();
      response.json(await renderCart(models, request.authUser._id, cart));
    },
  );

  router.delete('/cart', authenticate, requireCustomer, async (request, response) => {
    await models.Cart.findOneAndDelete({
      customerId: request.authUser._id,
      status: 'active',
    }).exec();
    response.json(await renderCart(models, request.authUser._id, null));
  });

  router.post(
    '/cart/park',
    authenticate,
    requireCustomer,
    async (request, response) => {
      assertBody(request.body ?? {}, ['vendorId']);
      const cart = await models.Cart.findOne({
        customerId: request.authUser._id,
        status: 'active',
      }).exec();
      if (!cart) throw new CommerceApiError(404, 'No active cart to park.');
      if (
        request.body.vendorId &&
        !cart.vendorId.equals(objectId(request.body.vendorId, 'vendorId'))
      ) {
        throw new CommerceApiError(409, 'The active cart has changed.');
      }
      cart.status = 'parked';
      await cart.save();
      const vendor = await models.Vendor.findById(cart.vendorId)
        .select('storeName')
        .lean()
        .exec();
      response.json({
        parked: {
          id: cart._id.toString(),
          vendorId: cart.vendorId.toString(),
          storeName: vendor?.storeName ?? 'Store',
          itemCount: cart.items.reduce((sum, item) => sum + item.qty, 0),
          updatedAt: cart.updatedAt.toISOString(),
        },
        cart: await renderCart(models, request.authUser._id, null),
      });
    },
  );

  router.post(
    '/checkout/validate',
    authenticate,
    requireCustomer,
    async (request, response) => {
      assertBody(request.body, [
        'vendorId',
        'addressId',
        'couponCode',
        'paymentMethod',
      ]);
      if (
        request.body.couponCode !== undefined &&
        (typeof request.body.couponCode !== 'string' ||
          request.body.couponCode.length > 32)
      ) {
        throw new CommerceApiError(400, 'couponCode is invalid.');
      }
      if (
        request.body.paymentMethod !== undefined &&
        !['online', 'cod'].includes(request.body.paymentMethod)
      ) {
        throw new CommerceApiError(400, 'paymentMethod must be online or cod.');
      }
      const quote = await checkoutQuote(
        models,
        { ...request.body, customerId: request.authUser._id },
        undefined,
        providerConfigured,
      );
      response.json(publicQuote(quote));
    },
  );

  router.post('/checkout', authenticate, requireCustomer, async (request, response) => {
    assertBody(request.body, [
      'vendorId',
      'addressId',
      'paymentMethod',
      'couponCode',
    ]);
    const { vendorId, addressId, paymentMethod } = request.body;
    objectId(vendorId, 'vendorId');
    objectId(addressId, 'addressId');
    if (!['online', 'cod'].includes(paymentMethod)) {
      throw new CommerceApiError(400, 'paymentMethod must be online or cod.');
    }
    if (
      request.body.couponCode !== undefined &&
      (typeof request.body.couponCode !== 'string' ||
        request.body.couponCode.length > 32)
    ) {
      throw new CommerceApiError(400, 'couponCode is invalid.');
    }
    const idempotencyKey = request.get('Idempotency-Key');
    if (
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.length < 8 ||
      idempotencyKey.length > 128 ||
      !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey)
    ) {
      throw new CommerceApiError(
        400,
        'A valid Idempotency-Key header is required.',
      );
    }
    if (paymentMethod === 'online' && !providerConfigured) {
      throw new CommerceApiError(
        503,
        'Online payment is not available. Choose cash on delivery.',
      );
    }

    const customerId = request.authUser._id;
    const otpKey = auth.config.jwtAccessSecret;
    const fingerprint = crypto
      .createHash('sha256')
      .update(
        JSON.stringify([
          vendorId,
          addressId,
          paymentMethod,
          request.body.couponCode?.trim().toUpperCase() ?? null,
        ]),
      )
      .digest('hex');
    const existing = await models.Order.findOne({
      customerId,
      idempotencyKey,
    })
      .exec();
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) {
        throw new CommerceApiError(
          409,
          'This Idempotency-Key was already used for a different checkout.',
        );
      }
      response.status(201).json(orderResponse(existing, keyId, otpKey));
      return;
    }

    const input = {
      ...request.body,
      customerId,
      paymentMethod,
    };
    const preview = await checkoutQuote(models, input, undefined, providerConfigured);
    if (!preview.checkoutReady) {
      throw new CommerceApiError(409, preview.issues[0]?.message ?? 'Checkout is not ready.');
    }

    const orderNo = `SM-${Date.now()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    let providerOrder = null;
    if (paymentMethod === 'online') {
      try {
        providerOrder = await razorpay.orders.create({
          amount: preview.pricing.grandTotal,
          currency: CURRENCY,
          receipt: orderNo,
          notes: { customerId: customerId.toString() },
        });
        if (
          !providerOrder?.id ||
          providerOrder.amount !== preview.pricing.grandTotal ||
          providerOrder.currency !== CURRENCY
        ) {
          throw new Error('Payment provider returned an invalid order.');
        }
      } catch (error) {
        console.error('Razorpay order creation failed:', error);
        throw new CommerceApiError(502, 'Unable to start online payment.');
      }
    }

    const session = await models.Order.db.startSession();
    let createdOrder = null;
    try {
      await session.withTransaction(async () => {
        const quote = await checkoutQuote(
          models,
          input,
          session,
          providerConfigured,
        );
        if (!quote.checkoutReady) {
          throw new CommerceApiError(
            409,
            quote.issues[0]?.message ?? 'Checkout is not ready.',
          );
        }
        if (quote.pricing.grandTotal !== preview.pricing.grandTotal) {
          throw new CommerceApiError(
            409,
            'The cart total changed. Review the updated total and retry.',
          );
        }

        for (const line of quote._lines) {
          const inventoryUpdate = await models.Inventory.updateOne(
            {
              vendorId: quote._vendor._id,
              productId: new mongoose.Types.ObjectId(line.productId),
              $expr: {
                $gte: [
                  { $subtract: ['$stock', { $ifNull: ['$reserved', 0] }] },
                  line.qty,
                ],
              },
            },
            {
              $inc:
                paymentMethod === 'online'
                  ? { reserved: line.qty }
                  : { stock: -line.qty },
            },
            { session },
          ).exec();
          if (inventoryUpdate.modifiedCount !== 1) {
            throw new CommerceApiError(
              409,
              `${line.name} no longer has enough stock.`,
            );
          }
        }

        const address = quote._address;
        const orderId = new mongoose.Types.ObjectId();
        const otp = deliveryOtp(orderId, otpKey);
        const placedAt = new Date();
        const order = new models.Order({
          _id: orderId,
          orderNo,
          customerId,
          vendorId: quote._vendor._id,
          items: quote._lines.map(line => ({
            productId: new mongoose.Types.ObjectId(line.productId),
            name: line.name,
            image: line.image,
            unit:
              line.unit && line.unitValue
                ? `${line.unitValue} ${line.unit}`
                : 'piece',
            price: line.currentPrice,
            qty: line.qty,
            lineTotal: line.currentPrice * line.qty,
            fulfilled: true,
          })),
          pricing: quote.pricing,
          address: {
            label: address.label,
            line1: address.line1,
            line2: address.line2 ?? null,
            city: address.city,
            state: address.state ?? null,
            pincode: address.pincode,
            location: address.location,
            phone: address.phone,
          },
          status: 'placed',
          statusHistory: [
            {
              from: null,
              to: 'placed',
              byRole: 'customer',
              reason: null,
              at: placedAt,
            },
          ],
          payment: {
            method: paymentMethod,
            status: 'pending',
            provider: paymentMethod === 'online' ? 'razorpay' : null,
            providerOrderId: providerOrder?.id ?? null,
            amount: quote.pricing.grandTotal,
            currency: CURRENCY,
            expiresAt:
              paymentMethod === 'online'
                ? new Date(Date.now() + PAYMENT_HOLD_MS)
                : null,
          },
          idempotencyKey,
          requestFingerprint: fingerprint,
          deliveryOtpHash: otpHash(otp),
          placedAt,
        });
        await order.save({ session });
        await models.Notification.create(
          [{
            userId: customerId,
            type: 'order_placed',
            title: 'Order placed',
            body: `Your order ${orderNo} has been placed.`,
            data: { orderId: order._id.toString(), orderNo },
          }],
          { session },
        );
        quote._cart.status = 'converted';
        quote._cart.convertedOrderId = order._id;
        await quote._cart.save({ session });
        createdOrder = order;
      });
    } catch (error) {
      if (isDuplicateKey(error)) {
        const replay = await models.Order.findOne({ customerId, idempotencyKey }).exec();
        if (replay && replay.requestFingerprint === fingerprint) {
          response.status(201).json(orderResponse(replay, keyId, otpKey));
          return;
        }
      }
      throw error;
    } finally {
      await session.endSession();
    }
    if (!createdOrder) {
      throw new CommerceApiError(500, 'Checkout did not create an order.');
    }
    response.status(201).json(orderResponse(createdOrder, keyId, otpKey));
  });

  async function completePayment(order, providerPaymentId) {
    const session = await models.Order.db.startSession();
    let status = 'pending';
    try {
      await session.withTransaction(async () => {
        const current = await models.Order.findOne({
          _id: order._id,
          customerId: order.customerId,
        })
          .session(session)
          .exec();
        if (!current) throw new CommerceApiError(404, 'Order not found.');
        if (current.payment.status === 'paid') {
          status = 'paid';
          return;
        }
        if (
          current.payment.method !== 'online' ||
          current.payment.status !== 'pending' ||
          current.payment.providerOrderId !== order.payment.providerOrderId
        ) {
          throw new CommerceApiError(409, 'This payment is no longer pending.');
        }
        for (const item of current.items) {
          const result = await models.Inventory.updateOne(
            {
              vendorId: current.vendorId,
              productId: item.productId,
              stock: { $gte: item.qty },
              reserved: { $gte: item.qty },
            },
            { $inc: { stock: -item.qty, reserved: -item.qty } },
            { session },
          ).exec();
          if (result.modifiedCount !== 1) {
            throw new CommerceApiError(
              409,
              'Reserved inventory could not be committed. Contact support.',
            );
          }
        }
        current.payment.status = 'paid';
        current.payment.providerPaymentId = providerPaymentId;
        current.payment.paidAt = new Date();
        current.payment.expiresAt = null;
        await current.save({ session });
        status = 'paid';
      });
    } finally {
      await session.endSession();
    }
    return status;
  }

  async function captureAndCommitPayment(order, gatewayPayment) {
    if (
      gatewayPayment.order_id !== order.payment.providerOrderId ||
      gatewayPayment.amount !== order.payment.amount ||
      gatewayPayment.currency !== CURRENCY ||
      !['authorized', 'captured'].includes(gatewayPayment.status)
    ) {
      throw new CommerceApiError(409, 'Razorpay has not confirmed this payment.');
    }
    const captured =
      gatewayPayment.status === 'authorized'
        ? await razorpay.payments.capture(
            gatewayPayment.id,
            order.payment.amount,
            CURRENCY,
          )
        : gatewayPayment;
    if (
      captured.id !== gatewayPayment.id ||
      captured.order_id !== order.payment.providerOrderId ||
      captured.amount !== order.payment.amount ||
      captured.currency !== CURRENCY ||
      captured.status !== 'captured'
    ) {
      throw new CommerceApiError(409, 'Razorpay has not captured this payment.');
    }
    const confirmedOrder = await razorpay.orders.fetch(
      order.payment.providerOrderId,
    );
    if (
      confirmedOrder.status !== 'paid' ||
      confirmedOrder.amount_paid < order.payment.amount
    ) {
      throw new CommerceApiError(
        409,
        'Razorpay has not confirmed the full order amount.',
      );
    }
    return completePayment(order, gatewayPayment.id);
  }

  async function resolveGatewayPayment(order) {
    const gatewayOrder = await razorpay.orders.fetch(
      order.payment.providerOrderId,
    );
    if (
      gatewayOrder.id !== order.payment.providerOrderId ||
      gatewayOrder.amount !== order.payment.amount ||
      gatewayOrder.currency !== CURRENCY
    ) {
      throw new Error('Razorpay order does not match the stored order.');
    }

    let payments = [];
    if (typeof razorpay.orders.fetchPayments === 'function') {
      const paymentResponse = await razorpay.orders.fetchPayments(
        order.payment.providerOrderId,
      );
      payments = paymentResponse.items ?? paymentResponse.data ?? [];
    }
    const successfulPayment = payments.find(payment =>
      ['authorized', 'captured'].includes(payment.status),
    );
    if (successfulPayment) {
      return captureAndCommitPayment(order, successfulPayment);
    }
    if (
      gatewayOrder.status === 'created' ||
      gatewayOrder.status === 'failed' ||
      (payments.length > 0 &&
        payments.every(payment => payment.status === 'failed'))
    ) {
      return 'unpaid';
    }
    return 'pending';
  }

  async function releasePendingOrder(
    orderId,
    customerId,
    reason = 'Payment expired',
    byRole = 'system',
  ) {
    const session = await models.Order.db.startSession();
    let released = false;
    try {
      await session.withTransaction(async () => {
        const order = await models.Order.findOne({
          _id: orderId,
          customerId,
          status: 'placed',
          'payment.method': 'online',
          'payment.status': 'pending',
        })
          .session(session)
          .exec();
        if (!order) return;
        for (const item of order.items) {
          const inventoryExists = await models.Inventory.exists({
            productId: item.productId,
          })
            .session(session)
            .exec();
          if (!inventoryExists) continue;
          const result = await models.Inventory.updateOne(
            {
              productId: item.productId,
              reserved: { $gte: item.qty },
            },
            { $inc: { reserved: -item.qty } },
            { session },
          ).exec();
          if (result.modifiedCount !== 1) {
            throw new Error('Could not release reserved inventory.');
          }
        }
        const cart = await models.Cart.findOne({
          convertedOrderId: order._id,
          status: 'converted',
        })
          .session(session)
          .exec();
        if (cart) {
          const active = await models.Cart.findOne({
            customerId: order.customerId,
            status: 'active',
          })
            .session(session)
            .exec();
          if (!active) {
            cart.status = 'active';
            cart.convertedOrderId = null;
            await cart.save({ session });
          } else if (!active.vendorId.equals(cart.vendorId)) {
            cart.status = 'parked';
            cart.convertedOrderId = null;
            await cart.save({ session });
          }
        }
        const cancelledAt = new Date();
        order.payment.status = 'failed';
        order.payment.expiresAt = null;
        order.statusHistory.push({
          from: order.status,
          to: 'cancelled',
          byRole,
          reason,
          at: cancelledAt,
        });
        order.status = 'cancelled';
        order.cancellation = { by: byRole, reason, at: cancelledAt };
        await order.save({ session });
        await models.Notification.create(
          [{
            userId: order.customerId,
            type: 'order_cancelled',
            title: 'Order cancelled',
            body: `Your order ${order.orderNo} was cancelled.`,
            data: { orderId: order._id.toString(), orderNo: order.orderNo },
          }],
          { session },
        );
        released = true;
      });
    } finally {
      await session.endSession();
    }
    return released;
  }

  async function cancelCodOrder(orderId, customerId, reason) {
    const session = await models.Order.db.startSession();
    let cancelled = null;
    try {
      await session.withTransaction(async () => {
        const order = await models.Order.findOne({
          _id: orderId,
          customerId,
          status: 'placed',
          'payment.method': 'cod',
          'payment.status': 'pending',
        })
          .session(session)
          .exec();
        if (!order) return;
        for (const item of order.items) {
          const restored = await models.Inventory.updateOne(
            { vendorId: order.vendorId, productId: item.productId },
            { $inc: { stock: item.qty } },
            { session },
          ).exec();
          if (restored.modifiedCount !== 1) {
            throw new CommerceApiError(
              409,
              'Order stock could not be restored. Please contact support.',
            );
          }
        }
        const cancelledAt = new Date();
        order.statusHistory.push({
          from: order.status,
          to: 'cancelled',
          byRole: 'customer',
          reason,
          at: cancelledAt,
        });
        order.status = 'cancelled';
        order.cancellation = {
          by: 'customer',
          reason,
          at: cancelledAt,
        };
        await order.save({ session });
        await models.Notification.create(
          [{
            userId: order.customerId,
            type: 'order_cancelled',
            title: 'Order cancelled',
            body: `Your order ${order.orderNo} was cancelled.`,
            data: { orderId: order._id.toString(), orderNo: order.orderNo },
          }],
          { session },
        );
        cancelled = order;
      });
    } finally {
      await session.endSession();
    }
    return cancelled;
  }

  function cancellationResult(order) {
    return {
      orderId: order._id.toString(),
      status: order.status,
      payment: {
        method: order.payment?.method ?? 'unknown',
        status: order.payment?.status ?? 'unknown',
      },
      statusHistory: (order.statusHistory ?? []).map(event => ({
        from: event.from ?? null,
        to: event.to,
        byRole: event.byRole ?? null,
        reason: event.reason ?? null,
        at: new Date(event.at).toISOString(),
      })),
      cancellation: order.cancellation
        ? {
            by: order.cancellation.by ?? null,
            reason: order.cancellation.reason ?? null,
            at: order.cancellation.at
              ? new Date(order.cancellation.at).toISOString()
              : null,
          }
        : null,
    };
  }

  router.post(
    '/orders/:id/cancel',
    authenticate,
    requireCustomer,
    async (request, response) => {
      const body = request.body ?? {};
      assertBody(body, ['reason']);
      const orderId = objectId(request.params.id, 'orderId');
      const reason =
        body.reason === undefined
          ? 'Cancelled by customer'
          : typeof body.reason === 'string'
            ? body.reason.trim()
            : '';
      if (!reason || reason.length > 500) {
        throw new CommerceApiError(
          400,
          'Cancellation reason must be between 1 and 500 characters.',
        );
      }

      let order = await models.Order.findOne({
        _id: orderId,
        customerId: request.authUser._id,
      }).exec();
      if (!order) throw new CommerceApiError(404, 'Order not found.');
      if (order.status === 'cancelled') {
        response.json(cancellationResult(order));
        return;
      }
      if (order.status !== 'placed' || order.payment.status !== 'pending') {
        throw new CommerceApiError(
          409,
          'This order can no longer be cancelled.',
        );
      }

      if (order.payment.method === 'cod') {
        const cancelled = await cancelCodOrder(
          orderId,
          request.authUser._id,
          reason,
        );
        if (!cancelled) {
          order = await models.Order.findOne({
            _id: orderId,
            customerId: request.authUser._id,
          }).exec();
          if (!order) throw new CommerceApiError(404, 'Order not found.');
          if (order.status !== 'cancelled') {
            throw new CommerceApiError(
              409,
              'This order can no longer be cancelled.',
            );
          }
          response.json(cancellationResult(order));
          return;
        }
        response.json(cancellationResult(cancelled));
        return;
      }

      if (order.payment.method !== 'online') {
        throw new CommerceApiError(
          409,
          'This payment method cannot be cancelled from the app.',
        );
      }
      if (order.payment.providerOrderId) {
        if (!providerConfigured) {
          throw new CommerceApiError(503, 'Payment provider is not available.');
        }
        let gatewayState;
        try {
          gatewayState = await resolveGatewayPayment(order);
        } catch (error) {
          console.error('Could not resolve payment before order cancellation:', error);
          throw new CommerceApiError(
            502,
            'Payment status is unknown. Please check My Orders before retrying.',
          );
        }
        if (gatewayState === 'paid') {
          throw new CommerceApiError(
            409,
            'This order has already been paid and cannot be cancelled in the app.',
          );
        }
        if (gatewayState !== 'unpaid') {
          throw new CommerceApiError(
            409,
            'Payment status is still pending. Please check My Orders.',
          );
        }
      }

      const released = await releasePendingOrder(
        orderId,
        request.authUser._id,
        reason,
        'customer',
      );
      order = await models.Order.findOne({
        _id: orderId,
        customerId: request.authUser._id,
      }).exec();
      if (!order) throw new CommerceApiError(404, 'Order not found.');
      if (!released && order.status !== 'cancelled') {
        throw new CommerceApiError(
          409,
          'This order can no longer be cancelled.',
        );
      }
      response.json(cancellationResult(order));
    },
  );

  router.post(
    '/payments/:orderId/verify',
    authenticate,
    requireCustomer,
    async (request, response) => {
      assertBody(request.body, [
        'providerOrderId',
        'providerPaymentId',
        'signature',
      ]);
      const orderId = objectId(request.params.orderId, 'orderId');
      const { providerOrderId, providerPaymentId, signature } = request.body;
      const order = await models.Order.findOne({
        _id: orderId,
        customerId: request.authUser._id,
      }).exec();
      if (!order) throw new CommerceApiError(404, 'Order not found.');
      if (order.payment.method !== 'online') {
        throw new CommerceApiError(409, 'This order is not an online payment.');
      }
      if (order.payment.providerOrderId !== providerOrderId) {
        throw new CommerceApiError(409, 'Payment does not match this order.');
      }
      if (order.payment.status === 'paid') {
        response.json({ status: 'paid' });
        return;
      }
      if (order.payment.status !== 'pending') {
        throw new CommerceApiError(409, 'Payment does not match this order.');
      }
      if (!providerConfigured) {
        throw new CommerceApiError(503, 'Payment provider is not configured.');
      }
      if (
        !paymentSignature({
          providerOrderId,
          providerPaymentId,
          signature,
          keySecret,
        })
      ) {
        throw new CommerceApiError(400, 'The payment signature is invalid.');
      }

      let payment;
      try {
        const [gatewayOrder, gatewayPayment] = await Promise.all([
          razorpay.orders.fetch(providerOrderId),
          razorpay.payments.fetch(providerPaymentId),
        ]);
        if (
          gatewayOrder.id !== providerOrderId ||
          gatewayOrder.amount !== order.payment.amount ||
          gatewayOrder.currency !== CURRENCY ||
          gatewayPayment.id !== providerPaymentId ||
          gatewayPayment.order_id !== providerOrderId
        ) {
          throw new CommerceApiError(
            400,
            'Razorpay has not confirmed this payment.',
          );
        }
        payment = gatewayPayment;
      } catch (error) {
        if (error instanceof CommerceApiError) throw error;
        console.error('Razorpay payment verification failed:', error);
        throw new CommerceApiError(502, 'Unable to verify the Razorpay payment.');
      }

      response.json({
        status: await captureAndCommitPayment(order, payment),
      });
    },
  );

  router.post(
    '/payments/:orderId/cancel',
    authenticate,
    requireCustomer,
    async (request, response) => {
      assertBody(request.body ?? {}, []);
      const orderId = objectId(request.params.orderId, 'orderId');
      const order = await models.Order.findOne({
        _id: orderId,
        customerId: request.authUser._id,
      }).exec();
      if (!order) throw new CommerceApiError(404, 'Order not found.');
      if (order.payment.status === 'paid') {
        response.json({ status: 'paid' });
        return;
      }
      if (
        order.payment.method !== 'online' ||
        order.payment.status !== 'pending'
      ) {
        response.json({ status: order.payment.status });
        return;
      }

      let gatewayState = 'unpaid';
      if (order.payment.providerOrderId) {
        if (!providerConfigured) {
          throw new CommerceApiError(503, 'Payment provider is not available.');
        }
        try {
          gatewayState = await resolveGatewayPayment(order);
        } catch (error) {
          console.error('Could not resolve payment before cancellation:', error);
          throw new CommerceApiError(
            502,
            'Payment status is unknown. Please check My Orders before retrying.',
          );
        }
      }
      if (gatewayState === 'paid') {
        response.json({ status: 'paid' });
        return;
      }
      if (gatewayState !== 'unpaid') {
        throw new CommerceApiError(
          409,
          'Payment status is still pending. Please check My Orders.',
        );
      }
      const released = await releasePendingOrder(
        order._id,
        request.authUser._id,
        'Payment cancelled by customer',
        'customer',
      );
      if (!released) {
        const current = await models.Order.findOne({
          _id: order._id,
          customerId: request.authUser._id,
        }).exec();
        response.json({ status: current?.payment?.status ?? 'unknown' });
        return;
      }
      response.json({ status: 'cancelled' });
    },
  );

  router.sweepExpiredPayments = async (now = new Date()) => {
    const expired = await models.Order.find({
      'payment.method': 'online',
      'payment.status': 'pending',
      'payment.expiresAt': { $lte: now },
    })
      .sort({ 'payment.expiresAt': 1 })
      .limit(100)
      .exec();
    let released = 0;
    for (const order of expired) {
      try {
        let state = 'unpaid';
        if (order.payment.providerOrderId) {
          if (!providerConfigured) continue;
          state = await resolveGatewayPayment(order);
        }
        if (
          state === 'unpaid' &&
          (await releasePendingOrder(
            order._id,
            order.customerId,
            'Payment expired',
            'system',
          ))
        ) {
          released += 1;
        }
      } catch (error) {
        console.error(
          `Unable to reconcile expired order ${order.orderNo}:`,
          error,
        );
      }
    }
    return released;
  };

  router.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    const status =
      error instanceof AuthError || error instanceof CommerceApiError
        ? error.status
        : 500;
    if (status >= 500) console.error('Cart/checkout API request failed:', error);
    response.status(status).type('application/problem+json').json({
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

module.exports = { createCartCheckoutRouter };
