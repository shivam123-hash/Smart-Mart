const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { createApp } = require('../src/app');
const { createAuthModels } = require('../src/auth/models');
const { createHomeModels } = require('../src/home/models');

const config = {
  nodeEnv: 'test',
  jwtAccessSecret: 'access-secret-for-smartmart-commerce-test-0001',
  jwtRefreshSecret: 'refresh-secret-for-smartmart-commerce-test-0002',
  jwtAccessTtl: '15m',
  jwtRefreshTtl: '7d',
  argon2Pepper: 'test-pepper-for-smartmart-commerce-only-00001',
  refreshCookieName: 'smartmart_rt',
};
const keySecret = 'razorpay-test-secret-for-smartmart';

let mongo;
let server;
let application;
let baseUrl;
let authModels;
let homeModels;
let gatewayOrderSequence = 0;
const gatewayOrders = new Map();
const gatewayPayments = new Map();

function accessToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, tokenType: 'access' },
    config.jwtAccessSecret,
    { expiresIn: '15m' },
  );
}

function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  return fetch(`${baseUrl}/api/v1${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function signedPayment(providerOrderId, providerPaymentId) {
  return crypto
    .createHmac('sha256', keySecret)
    .update(`${providerOrderId}|${providerPaymentId}`)
    .digest('hex');
}

async function createCustomer(phone, name = 'Commerce Customer') {
  return authModels.User.create({
    name,
    phone,
    passwordHash: 'unused-password-hash',
    role: 'customer',
    status: 'active',
  });
}

async function createStore(slug) {
  const vendor = await homeModels.Vendor.create({
    storeName: 'Commerce Test Store',
    slug,
    location: { type: 'Point', coordinates: [77.6, 12.9] },
    status: 'approved',
    isOpen: true,
    codEnabled: true,
    serviceRadiusKm: 5,
  });
  const category = await homeModels.Category.create({
    name: `Category ${slug}`,
    slug: `category-${slug}`,
    aisleKey: 'fruits',
  });
  const product = await homeModels.Product.create({
    vendorId: vendor._id,
    categoryId: category._id,
    name: `Product ${slug}`,
    slug: `product-${slug}`,
    sku: `SKU-${slug}`,
    images: ['/products/commerce-test.jpg'],
    unit: 'piece',
    unitValue: 1,
    mrp: 12000,
    price: 10000,
  });
  const inventory = await homeModels.Inventory.create({
    vendorId: vendor._id,
    productId: product._id,
    stock: 10,
    reserved: 0,
  });
  return { vendor, product, inventory };
}

async function createAddress(customer) {
  return homeModels.Address.create({
    customerId: customer._id,
    label: 'Home',
    line1: '10 Test Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560001',
    location: { type: 'Point', coordinates: [77.6001, 12.9001] },
    phone: customer.phone,
    isDefault: true,
  });
}

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri(), { dbName: 'smartmart_commerce_test' });
  authModels = createAuthModels();
  homeModels = createHomeModels();
  await Promise.all(
    [...Object.values(authModels), ...Object.values(homeModels)].map(model =>
      model.init(),
    ),
  );

  const razorpay = {
    orders: {
      create: async ({ amount, currency }) => {
        const id = `order_test_${++gatewayOrderSequence}`;
        const order = {
          id,
          amount,
          amount_paid: 0,
          currency,
          status: 'created',
        };
        gatewayOrders.set(id, order);
        return { ...order };
      },
      fetch: async id => {
        const order = gatewayOrders.get(id);
        if (!order) throw new Error('Unknown gateway order');
        return { ...order };
      },
      fetchPayments: async orderId => ({
        items: [...gatewayPayments.values()]
          .filter(payment => payment.order_id === orderId)
          .map(payment => ({ ...payment })),
      }),
    },
    payments: {
      fetch: async id => {
        const payment = gatewayPayments.get(id);
        if (!payment) throw new Error('Unknown gateway payment');
        return { ...payment };
      },
      capture: async (id, amount, currency) => {
        const payment = gatewayPayments.get(id);
        if (!payment || payment.amount !== amount || payment.currency !== currency) {
          throw new Error('Gateway capture mismatch');
        }
        payment.status = 'captured';
        const order = gatewayOrders.get(payment.order_id);
        order.amount_paid = amount;
        order.status = 'paid';
        return { ...payment };
      },
    },
  };
  application = createApp({
    razorpay,
    keyId: 'rzp_test_smartmart',
    keySecret,
    auth: { config, models: authModels },
    home: { models: homeModels },
  });
  server = application.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve())),
    );
  }
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('cart operations are customer-scoped and preserve parked store baskets', async () => {
  const customer = await createCustomer('9876543301');
  const otherCustomer = await createCustomer('9876543302', 'Other Customer');
  const firstStore = await createStore('cart-first-store');
  const secondStore = await createStore('cart-second-store');
  const token = accessToken(customer);

  assert.equal((await api('/cart')).status, 401);
  const empty = await (await api('/cart', { token })).json();
  assert.equal(empty.id, null);
  assert.deepEqual(empty.items, []);

  const firstAdd = await api('/cart/items', {
    method: 'POST',
    token,
    body: {
      vendorId: firstStore.vendor._id.toString(),
      productId: firstStore.product._id.toString(),
      qty: 1,
    },
  });
  assert.equal(firstAdd.status, 200);
  assert.equal((await firstAdd.json()).cart.itemCount, 1);

  const secondAdd = await api('/cart/items', {
    method: 'POST',
    token,
    body: {
      vendorId: firstStore.vendor._id.toString(),
      productId: firstStore.product._id.toString(),
      qty: 1,
    },
  });
  assert.equal((await secondAdd.json()).cart.items[0].qty, 2);

  const updated = await api(`/cart/items/${firstStore.product._id}`, {
    method: 'PATCH',
    token,
    body: { qty: 3 },
  });
  assert.equal((await updated.json()).itemCount, 3);

  const switchStore = await api('/cart/items', {
    method: 'POST',
    token,
    body: {
      vendorId: secondStore.vendor._id.toString(),
      productId: secondStore.product._id.toString(),
    },
  });
  const switched = await switchStore.json();
  assert.equal(switched.cart.vendorId, secondStore.vendor._id.toString());
  assert.equal(switched.parked.vendorId, firstStore.vendor._id.toString());

  const parked = await (
    await api(`/cart?vendorId=${firstStore.vendor._id}`, { token })
  ).json();
  assert.equal(parked.status, 'parked');
  assert.equal(parked.items[0].qty, 3);
  assert.deepEqual((await (await api('/cart', { token: accessToken(otherCustomer) })).json()).items, []);

  const cleared = await api('/cart', { method: 'DELETE', token });
  assert.equal((await cleared.json()).id, null);
  const remaining = await (await api('/cart', { token })).json();
  assert.equal(remaining.id, null);
  assert.equal(remaining.parkedCarts.length, 1);
});

test('checkout prices live catalogue data, enforces idempotency, and commits COD stock once', async () => {
  const customer = await createCustomer('9876543303');
  const token = accessToken(customer);
  const { vendor, product, inventory } = await createStore('checkout-cod-store');
  const address = await createAddress(customer);
  const add = await api('/cart/items', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor._id.toString(),
      productId: product._id.toString(),
      qty: 2,
    },
  });
  assert.equal(add.status, 200);

  const quoteResponse = await api('/checkout/validate', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor._id.toString(),
      addressId: address._id.toString(),
      paymentMethod: 'cod',
      couponCode: 'SAVE10',
    },
  });
  assert.equal(quoteResponse.status, 200);
  const quote = await quoteResponse.json();
  assert.equal(quote.checkoutReady, true);
  assert.deepEqual(quote.pricing, {
    itemsSubtotal: 20000,
    discount: 1000,
    deliveryFee: 2000,
    taxes: 950,
    grandTotal: 21950,
  });
  assert.deepEqual(quote.coupon, { code: 'SAVE10', discount: 1000 });
  assert.equal(quote.delivery.serviceable, true);

  const place = () =>
    api('/checkout', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': 'cod-checkout-key-0001' },
      body: {
        vendorId: vendor._id.toString(),
        addressId: address._id.toString(),
        paymentMethod: 'cod',
        couponCode: 'SAVE10',
      },
    });
  const placedResponse = await place();
  assert.equal(placedResponse.status, 201);
  const placed = await placedResponse.json();
  assert.equal(placed.payment.next, 'pay_on_delivery');
  assert.equal(placed.payment.method, 'cod');
  assert.equal(placed.gatewayOrder, null);
  assert.match(placed.deliveryOtp, /^\d{4}$/);
  const placedNotifications = await (
    await api('/notifications', { token })
  ).json();
  assert.equal(placedNotifications.meta.pages, 1);
  assert.equal(placedNotifications.data[0].type, 'order_placed');
  assert.equal(placedNotifications.data[0].data.orderId, placed.order.id);

  const replay = await place();
  assert.equal(replay.status, 201);
  assert.equal((await replay.json()).order.id, placed.order.id);
  assert.equal((await homeModels.Inventory.findById(inventory._id).lean()).stock, 8);
  assert.equal((await (await api('/notifications', { token })).json()).meta.total, 1);

  const mismatch = await api('/checkout', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': 'cod-checkout-key-0001' },
    body: {
      vendorId: vendor._id.toString(),
      addressId: address._id.toString(),
      paymentMethod: 'online',
      couponCode: 'SAVE10',
    },
  });
  assert.equal(mismatch.status, 409);

  const otherCustomer = await createCustomer('9876543399', 'Other Customer');
  const listed = await api('/orders?page=1&limit=1&status=placed', { token });
  assert.equal(listed.status, 200);
  const orderPage = await listed.json();
  assert.equal(orderPage.meta.total, 1);
  assert.equal(orderPage.data[0].id, placed.order.id);

  const detailResponse = await api(`/orders/${placed.order.id}`, { token });
  assert.equal(detailResponse.status, 200);
  const detail = await detailResponse.json();
  assert.equal(detail.status, 'placed');
  assert.equal(detail.canCancel, true);
  assert.equal(detail.address.line1, '10 Test Road');
  assert.deepEqual(detail.statusHistory.map(event => event.to), ['placed']);
  assert.equal((await api(`/orders/${placed.order.id}`, {
    token: accessToken(otherCustomer),
  })).status, 404);

  const trackResponse = await api(`/orders/${placed.order.id}/track`, { token });
  assert.equal(trackResponse.status, 200);
  const tracking = await trackResponse.json();
  assert.equal(tracking.status, 'placed');
  assert.equal(tracking.vendor.name, vendor.storeName);
  assert.equal(tracking.statusHistory[0].to, 'placed');

  const unsupportedStatus = await api('/orders?status=unknown_status', { token });
  assert.equal(unsupportedStatus.status, 400);

  const cancellation = await api(`/orders/${placed.order.id}/cancel`, {
    method: 'POST',
    token,
    body: { reason: 'Customer changed their mind' },
  });
  assert.equal(cancellation.status, 200);
  const cancelledOrder = await cancellation.json();
  assert.equal(cancelledOrder.status, 'cancelled');
  assert.equal(cancelledOrder.cancellation.reason, 'Customer changed their mind');
  assert.equal(cancelledOrder.statusHistory.at(-1).to, 'cancelled');
  assert.equal((await homeModels.Inventory.findById(inventory._id).lean()).stock, 10);
  const cancelledPage = await (
    await api('/orders?status=cancelled', { token })
  ).json();
  assert.equal(cancelledPage.meta.total, 1);
  const cancelledNotifications = await (
    await api('/notifications', { token })
  ).json();
  assert.equal(cancelledNotifications.meta.total, 2);
  assert.equal(cancelledNotifications.data[0].type, 'order_cancelled');
});

test('notification inbox and preferences are authenticated and user-scoped', async () => {
  const owner = await createCustomer('9876543311', 'Notification Owner');
  const other = await createCustomer('9876543312', 'Notification Other');
  const deliveryUser = await authModels.User.create({
    name: 'Notification Delivery',
    phone: '9876543313',
    passwordHash: 'unused-password-hash',
    role: 'delivery',
    status: 'active',
  });
  const ownerToken = accessToken(owner);
  const otherToken = accessToken(other);
  const deliveryToken = accessToken(deliveryUser);
  const [first, second] = await homeModels.Notification.create([
    {
      userId: owner._id,
      type: 'order_placed',
      title: 'Order placed',
      body: 'Your order was placed.',
      data: { orderId: 'order-1' },
    },
    {
      userId: owner._id,
      type: 'promotion',
      title: 'Special offer',
      body: 'A new offer is available.',
    },
  ]);
  await homeModels.Notification.create({
    userId: other._id,
    type: 'system',
    title: 'Private',
    body: 'Private notification.',
  });

  assert.equal((await api('/notifications')).status, 401);
  assert.equal((await api('/notifications', { token: deliveryToken })).status, 200);
  const pageResponse = await api('/notifications?page=1&limit=1', {
    token: ownerToken,
  });
  assert.equal(pageResponse.status, 200);
  const page = await pageResponse.json();
  assert.equal(page.meta.total, 2);
  assert.equal(page.meta.pages, 2);
  assert.equal(page.data.length, 1);
  const unreadPage = await api('/notifications?unreadOnly=true', { token: ownerToken });
  assert.equal((await unreadPage.json()).meta.total, 2);
  assert.equal((await api('/notifications?unreadOnly=maybe', { token: ownerToken })).status, 400);

  assert.equal(
    (await api(`/notifications/${first._id}/read`, {
      method: 'PATCH',
      token: otherToken,
    })).status,
    404,
  );
  assert.equal(
    (await api(`/notifications/${first._id}`, {
      method: 'DELETE',
      token: otherToken,
    })).status,
    404,
  );

  const marked = await api(`/notifications/${first._id}/read`, {
    method: 'PATCH',
    token: ownerToken,
  });
  assert.equal(marked.status, 200);
  assert.ok((await marked.json()).readAt);
  assert.equal((await (await api('/notifications/unread-count', { token: ownerToken })).json()).count, 1);
  assert.equal(
    (await (await api('/notifications/read-all', {
      method: 'POST',
      token: ownerToken,
    })).json()).updated,
    1,
  );

  const defaults = await (await api('/notifications/preferences', { token: ownerToken })).json();
  assert.deepEqual(defaults, {
    push: true,
    email: true,
    sms: true,
    orderUpdates: true,
    offers: true,
  });
  const updated = await api('/notifications/preferences', {
    method: 'PATCH',
    token: ownerToken,
    body: { offers: false, push: false },
  });
  assert.equal(updated.status, 200);
  assert.deepEqual(await updated.json(), { ...defaults, offers: false, push: false });
  assert.equal(
    (await api('/notifications/preferences', {
      method: 'PATCH',
      token: ownerToken,
      body: { role: 'delivery' },
    })).status,
    400,
  );

  assert.equal(
    (await api(`/notifications/${second._id}`, {
      method: 'DELETE',
      token: ownerToken,
    })).status,
    200,
  );
  assert.deepEqual(
    await (await api('/notifications', { method: 'DELETE', token: ownerToken })).json(),
    { deleted: 1 },
  );
  assert.equal(
    (await (await api('/notifications', { token: otherToken })).json()).meta.total,
    1,
  );
});

test('online checkout verifies ownership, signature, capture, and safe cancellation', async () => {
  const customer = await createCustomer('9876543304');
  const otherCustomer = await createCustomer('9876543305', 'Other Buyer');
  const token = accessToken(customer);
  const otherToken = accessToken(otherCustomer);
  const { vendor, product, inventory } = await createStore('checkout-online-store');
  const address = await createAddress(customer);
  const add = await api('/cart/items', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor._id.toString(),
      productId: product._id.toString(),
      qty: 1,
    },
  });
  assert.equal(add.status, 200);

  const checkout = await api('/checkout', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': 'online-checkout-key-0001' },
    body: {
      vendorId: vendor._id.toString(),
      addressId: address._id.toString(),
      paymentMethod: 'online',
    },
  });
  assert.equal(checkout.status, 201);
  const placed = await checkout.json();
  assert.equal(placed.gatewayOrder.amount, 12500);
  assert.equal((await homeModels.Inventory.findById(inventory._id).lean()).reserved, 1);

  const providerOrderId = placed.gatewayOrder.providerOrderId;
  const providerPaymentId = 'pay_test_authorized';
  gatewayPayments.set(providerPaymentId, {
    id: providerPaymentId,
    order_id: providerOrderId,
    amount: placed.gatewayOrder.amount,
    currency: 'INR',
    status: 'authorized',
  });
  const verify = tokenValue =>
    api(`/payments/${placed.order.id}/verify`, {
      method: 'POST',
      token: tokenValue,
      body: {
        providerOrderId,
        providerPaymentId,
        signature: signedPayment(providerOrderId, providerPaymentId),
      },
    });
  assert.equal((await verify(otherToken)).status, 404);
  const invalidSignature = await api(`/payments/${placed.order.id}/verify`, {
    method: 'POST',
    token,
    body: { providerOrderId, providerPaymentId, signature: 'invalid' },
  });
  assert.equal(invalidSignature.status, 400);

  const verified = await verify(token);
  assert.equal(verified.status, 200);
  assert.deepEqual(await verified.json(), { status: 'paid' });
  const inventoryAfterPayment = await homeModels.Inventory.findById(inventory._id).lean();
  assert.equal(inventoryAfterPayment.stock, 9);
  assert.equal(inventoryAfterPayment.reserved, 0);
  assert.deepEqual(await (await verify(token)).json(), { status: 'paid' });

  const secondAdd = await api('/cart/items', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor._id.toString(),
      productId: product._id.toString(),
    },
  });
  assert.equal(secondAdd.status, 200);
  const secondCheckout = await api('/checkout', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': 'online-checkout-key-0002' },
    body: {
      vendorId: vendor._id.toString(),
      addressId: address._id.toString(),
      paymentMethod: 'online',
    },
  });
  const pendingOrder = await secondCheckout.json();
  const cancelled = await api(`/payments/${pendingOrder.order.id}/cancel`, {
    method: 'POST',
    token,
    body: {},
  });
  assert.deepEqual(await cancelled.json(), { status: 'cancelled' });
  assert.equal((await homeModels.Inventory.findById(inventory._id).lean()).reserved, 0);
  assert.equal((await (await api('/cart', { token })).json()).itemCount, 1);

  const thirdCheckout = await api('/checkout', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': 'online-checkout-key-0003' },
    body: {
      vendorId: vendor._id.toString(),
      addressId: address._id.toString(),
      paymentMethod: 'online',
    },
  });
  const thirdPendingOrder = await thirdCheckout.json();
  const orderCancellation = await api(`/orders/${thirdPendingOrder.order.id}/cancel`, {
    method: 'POST',
    token,
    body: { reason: 'Placed by mistake' },
  });
  assert.equal(orderCancellation.status, 200);
  assert.equal((await orderCancellation.json()).status, 'cancelled');
  assert.equal((await homeModels.Inventory.findById(inventory._id).lean()).reserved, 0);
});

test('expiry reconciliation releases only provider-confirmed unpaid reservations', async () => {
  const customer = await createCustomer('9876543306');
  const token = accessToken(customer);
  const { vendor, product, inventory } = await createStore('checkout-expiry-store');
  const address = await createAddress(customer);
  const add = await api('/cart/items', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor._id.toString(),
      productId: product._id.toString(),
      qty: 1,
    },
  });
  assert.equal(add.status, 200);

  const checkout = await api('/checkout', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': 'online-expiry-key-0001' },
    body: {
      vendorId: vendor._id.toString(),
      addressId: address._id.toString(),
      paymentMethod: 'online',
    },
  });
  assert.equal(checkout.status, 201);
  const placed = await checkout.json();
  await homeModels.Order.updateOne(
    { _id: placed.order.id },
    { $set: { 'payment.expiresAt': new Date(Date.now() - 1000) } },
  );

  assert.equal(await application.locals.sweepExpiredPayments(), 1);
  const order = await homeModels.Order.findById(placed.order.id).lean();
  assert.equal(order.status, 'cancelled');
  assert.equal(order.payment.status, 'failed');
  assert.equal((await homeModels.Inventory.findById(inventory._id).lean()).reserved, 0);
  assert.equal((await (await api('/cart', { token })).json()).itemCount, 1);
  const notifications = await (await api('/notifications', { token })).json();
  assert.equal(notifications.meta.total, 2);
  assert.equal(notifications.data[0].type, 'order_cancelled');
});
