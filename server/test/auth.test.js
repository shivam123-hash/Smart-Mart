const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { createApp } = require('../src/app');
const { createAuthModels } = require('../src/auth/models');
const { createHomeModels } = require('../src/home/models');

const config = {
  nodeEnv: 'test',
  jwtAccessSecret: 'access-secret-for-smartmart-test-only-0001',
  jwtRefreshSecret: 'refresh-secret-for-smartmart-test-only-0002',
  jwtAccessTtl: '15m',
  jwtRefreshTtl: '7d',
  argon2Pepper: 'test-pepper-for-smartmart-auth-only-00000001',
  refreshCookieName: 'smartmart_rt',
};

let mongo;
let server;
let baseUrl;
let models;
let homeModels;

async function post(path, body, cookie) {
  return fetch(`${baseUrl}/api/v1/auth${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

function get(path, token) {
  return fetch(`${baseUrl}/api/v1${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

function accessToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, tokenType: 'access' },
    config.jwtAccessSecret,
    { expiresIn: '15m' },
  );
}

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri(), { dbName: 'smartmart_auth_test' });
  models = createAuthModels();
  homeModels = createHomeModels();
  await Promise.all(
    [...Object.values(models), ...Object.values(homeModels)].map((model) => model.init()),
  );

  const app = createApp({
    auth: { config, models },
    home: { models: homeModels },
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('registers a customer only after phone OTP verification and rejects token reuse', async () => {
  const requested = await post('/register/request-otp', { phone: '9876543210' });
  assert.equal(requested.status, 200);
  const otpResult = await requested.json();
  assert.match(otpResult.devOtp, /^\d{6}$/);

  const verified = await post('/register/verify-otp', {
    requestId: otpResult.requestId,
    phone: '9876543210',
    otp: otpResult.devOtp,
  });
  assert.equal(verified.status, 200);
  const { registrationToken } = await verified.json();

  const registered = await post('/register', {
    registrationToken,
    name: 'Aman Sharma',
    password: 'MuchBetterPassphrase!42',
    email: 'AMAN@example.com',
  });
  assert.equal(registered.status, 201);
  const session = await registered.json();
  assert.equal(session.user.role, 'customer');
  assert.equal(session.user.email, 'aman@example.com');
  assert.ok(session.accessToken);
  assert.match(registered.headers.get('set-cookie'), /HttpOnly/i);

  const replay = await post('/register', {
    registrationToken,
    name: 'Second Account',
    password: 'AnotherSecurePassphrase!43',
  });
  assert.equal(replay.status, 401);
});

test('rejects role injection and limits OTP guesses', async () => {
  const roleInjection = await post('/register/request-otp', {
    phone: '9876543211',
    role: 'admin',
  });
  assert.equal(roleInjection.status, 400);

  const requested = await post('/register/request-otp', { phone: '9876543211' });
  const otpResult = await requested.json();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const wrong = await post('/register/verify-otp', {
      requestId: otpResult.requestId,
      phone: '9876543211',
      otp: '111111',
    });
    assert.equal(wrong.status, 400);
  }
  const locked = await post('/register/verify-otp', {
    requestId: otpResult.requestId,
    phone: '9876543211',
    otp: otpResult.devOtp,
  });
  assert.equal(locked.status, 400);
  assert.match((await locked.json()).detail, /too many incorrect attempts/i);
});

test('creates delivery applications as pending and refuses their login until approval', async () => {
  const applied = await post('/apply/rider', {
    name: 'Ramesh Kumar',
    phone: '9876543212',
    password: 'DeliveryPartnerSecure!44',
    vehicleType: 'scooter',
  });
  assert.equal(applied.status, 201);
  const application = await applied.json();
  assert.equal(application.status, 'pending');
  assert.equal(application.partnerId, application.applicationId);

  const partner = await models.DeliveryPartner.findById(application.partnerId).lean();
  assert.equal(partner.status, 'pending');
  assert.equal(partner.vehicleType, 'scooter');

  const login = await post('/login', {
    identifier: '9876543212',
    password: 'DeliveryPartnerSecure!44',
  });
  assert.equal(login.status, 401);
  assert.match((await login.json()).detail, /pending/i);
});

test('rotates refresh cookies, authenticates the current profile, and revokes sessions on logout', async () => {
  const user = await models.User.create({
    name: 'Aman',
    email: 'aman.login@example.com',
    phone: '9876543213',
    passwordHash: await require('argon2').hash('CustomerSecurePassword!45', {
      secret: Buffer.from(config.argon2Pepper),
    }),
    role: 'customer',
    status: 'active',
  });
  const login = await post('/login', {
    identifier: user.email,
    password: 'CustomerSecurePassword!45',
  });
  assert.equal(login.status, 200);
  const originalCookie = login.headers.get('set-cookie').split(';')[0];
  const accessToken = (await login.json()).accessToken;

  const me = await fetch(`${baseUrl}/api/v1/auth/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).id, user._id.toString());

  const refreshed = await post('/refresh', {}, originalCookie);
  assert.equal(refreshed.status, 200);
  const rotatedCookie = refreshed.headers.get('set-cookie').split(';')[0];
  assert.notEqual(rotatedCookie, originalCookie);

  const replay = await post('/refresh', {}, originalCookie);
  assert.equal(replay.status, 401);
  const revokedFamily = await post('/refresh', {}, rotatedCookie);
  assert.equal(revokedFamily.status, 401);

  const nextLogin = await post('/login', {
    identifier: user.email,
    password: 'CustomerSecurePassword!45',
  });
  const nextSession = await nextLogin.json();
  const nextCookie = nextLogin.headers.get('set-cookie').split(';')[0];
  const logout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${nextSession.accessToken}` },
  });
  assert.equal(logout.status, 204);
  const refreshAfterLogout = await post('/refresh', {}, nextCookie);
  assert.equal(refreshAfterLogout.status, 401);
});

test('customer profile and home API integration', async () => {
  const user = await models.User.create({
    name: 'Customer Profile',
    phone: '9876543214',
    passwordHash: await require('argon2').hash('CustomerProfilePassword!46', {
      secret: Buffer.from(config.argon2Pepper),
    }),
    role: 'customer',
    status: 'active',
  });

  test('serves approved stores, live-stock products, filtered search, and store categories', async () => {
    const vendor = await homeModels.Vendor.create({
      storeName: 'Green Basket Test Store',
      slug: 'green-basket-test',
      city: 'Bengaluru',
      location: { type: 'Point', coordinates: [77.6, 12.9] },
      status: 'approved',
      isOpen: true,
      rating: 4.7,
    });
    const category = await homeModels.Category.create({
      name: 'Fresh Fruits',
      slug: 'fresh-fruits-test',
      aisleKey: 'fruits',
      sortOrder: 1,
    });
    const product = await homeModels.Product.create({
      vendorId: vendor._id,
      categoryId: category._id,
      name: 'Fresh Test Apples',
      slug: 'fresh-test-apples',
      description: 'Crisp local apples.',
      sku: 'APL-HOME-1KG',
      searchText: 'fresh test apples fruit',
      images: ['/products/apple.jpg'],
      unit: 'kg',
      unitValue: 1,
      mrp: 15000,
      price: 12000,
      ratingAvg: 5,
      ratingCount: 1,
    });
    await homeModels.Inventory.create({
      vendorId: vendor._id,
      productId: product._id,
      stock: 8,
      reserved: 2,
    });

    const storesResponse = await get('/stores?limit=1');
    assert.equal(storesResponse.status, 200);
    const stores = await storesResponse.json();
    assert.equal(stores.data[0].id, vendor._id.toString());
    assert.equal(stores.data[0].location.lat, 12.9);
    assert.equal(stores.meta.total, 1);

    const productsResponse = await get('/products?aisleKey=fruits&limit=1');
    assert.equal(productsResponse.status, 200);
    const products = await productsResponse.json();
    assert.equal(products.data[0].id, product._id.toString());
    assert.equal(products.data[0].availableQty, 6);
    assert.equal(products.data[0].inStock, true);
    assert.equal(products.data[0].aisleKey, 'fruits');
    assert.equal(products.data[0].discountPct, 20);
    assert.equal(products.data[0].store.id, vendor._id.toString());

    const searchResponse = await get('/products?q=apples&limit=5');
    assert.equal(searchResponse.status, 200);
    assert.equal((await searchResponse.json()).data[0].id, product._id.toString());

    const categoriesResponse = await get(`/stores/${vendor._id}/categories`);
    assert.equal(categoriesResponse.status, 200);
    const categories = await categoriesResponse.json();
    assert.equal(categories[0].aisleKey, 'fruits');
    assert.equal(categories[0].categories[0].productCount, 1);

    const detailResponse = await get(`/products/${product._id}`);
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json();
    assert.equal(detail.description, 'Crisp local apples.');
    assert.equal(detail.sku, 'APL-HOME-1KG');
    assert.equal(detail.availableQty, 6);
    assert.equal(detail.category.name, 'Fresh Fruits');
    assert.equal(detail.store.storeName, vendor.storeName);

    await homeModels.ProductReview.create([
      {
        productId: product._id,
        vendorId: vendor._id,
        customerId: new mongoose.Types.ObjectId(),
        orderId: new mongoose.Types.ObjectId(),
        rating: 5,
        comment: 'Fresh and crisp.',
        authorName: 'Asha K.',
      },
      {
        productId: product._id,
        vendorId: vendor._id,
        customerId: new mongoose.Types.ObjectId(),
        orderId: new mongoose.Types.ObjectId(),
        rating: 1,
        comment: 'Hidden review.',
        authorName: 'Hidden Reviewer',
        isHidden: true,
      },
    ]);
    await homeModels.Product.updateOne(
      { _id: product._id },
      { $set: { ratingAvg: 1, ratingCount: 2 } },
    );
    const reviewsResponse = await get(`/products/${product._id}/reviews?limit=1`);
    assert.equal(reviewsResponse.status, 200);
    const reviews = await reviewsResponse.json();
    assert.equal(reviews.data.length, 1);
    assert.equal(reviews.data[0].authorName, 'Asha K.');
    assert.equal(reviews.data[0].verifiedPurchase, true);
    assert.equal(reviews.data[0].comment, 'Fresh and crisp.');
    assert.equal('customerId' in reviews.data[0], false);
    assert.deepEqual(reviews.summary, { average: 5, count: 1 });
    assert.equal((await get('/products/not-an-object-id')).status, 404);
    assert.equal(
      (await get(`/products/${product._id}/reviews?page=0`)).status,
      400,
    );

    const invalidPage = await get('/products?page=0');
    assert.equal(invalidPage.status, 400);
  });

  test('limits addresses and order previews to the signed-in customer and uses live reorder stock', async () => {
    const customer = await models.User.create({
      name: 'Home API Customer',
      phone: '9876543215',
      passwordHash: 'unused-password-hash',
      role: 'customer',
      status: 'active',
    });
    const otherCustomer = await models.User.create({
      name: 'Other Home Customer',
      phone: '9876543216',
      passwordHash: 'unused-password-hash',
      role: 'customer',
      status: 'active',
    });
    const vendor = await homeModels.Vendor.create({
      storeName: 'Order Again Test Store',
      slug: 'order-again-test',
      location: { type: 'Point', coordinates: [77.6, 12.9] },
      status: 'approved',
      isOpen: true,
    });
    const category = await homeModels.Category.create({
      name: 'Dairy Test',
      slug: 'dairy-test',
      aisleKey: 'dairy',
    });
    const product = await homeModels.Product.create({
      vendorId: vendor._id,
      categoryId: category._id,
      name: 'Test Milk',
      slug: 'test-milk',
      sku: 'MILK-HOME-1L',
      searchText: 'test milk dairy',
      unit: 'l',
      unitValue: 1,
      mrp: 6500,
      price: 6000,
    });
    await homeModels.Inventory.create({
      vendorId: vendor._id,
      productId: product._id,
      stock: 5,
      reserved: 2,
    });
    const address = await homeModels.Address.create({
      customerId: customer._id,
      label: 'Home',
      line1: '12 Test Road',
      city: 'Bengaluru',
      pincode: '560001',
      location: { type: 'Point', coordinates: [77.6, 12.9] },
      phone: customer.phone,
      isDefault: true,
    });
    const order = await homeModels.Order.create({
      orderNo: `HOME-${new mongoose.Types.ObjectId().toString()}`,
      customerId: customer._id,
      vendorId: vendor._id,
      items: [
        {
          productId: product._id,
          name: 'Test Milk',
          image: '/products/milk.jpg',
          unit: '1 l',
          price: 6500,
          qty: 4,
          lineTotal: 26000,
        },
      ],
      pricing: { grandTotal: 30000 },
      status: 'delivered',
      payment: { method: 'cash', status: 'paid' },
      placedAt: new Date('2025-01-01T10:00:00.000Z'),
    });
    const customerToken = accessToken(customer);

    const unauthorized = await get('/addresses');
    assert.equal(unauthorized.status, 401);

    const addressesResponse = await get('/addresses', customerToken);
    assert.equal(addressesResponse.status, 200);
    const addresses = await addressesResponse.json();
    assert.equal(addresses[0].id, address._id.toString());
    assert.equal(addresses[0].location.lat, 12.9);
    assert.equal(addresses[0].lat, 12.9);

    const recentResponse = await get('/orders?limit=3', customerToken);
    assert.equal(recentResponse.status, 200);
    const recent = await recentResponse.json();
    assert.equal(recent.data[0].id, order._id.toString());
    assert.equal(recent.data[0].itemCount, 4);
    assert.equal(recent.data[0].store.storeName, vendor.storeName);

    const previewResponse = await get(`/orders/${order._id}/reorder-preview`, customerToken);
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json();
    assert.equal(preview.addableCount, 1);
    assert.equal(preview.lines[0].availableQty, 3);
    assert.equal(preview.lines[0].addableQty, 3);
    assert.equal(preview.lines[0].product.price, 6000);

    const otherToken = accessToken(otherCustomer);
    const hiddenOrder = await get(`/orders/${order._id}/reorder-preview`, otherToken);
    assert.equal(hiddenOrder.status, 404);
    const hiddenAddresses = await get('/addresses', otherToken);
    assert.equal(hiddenAddresses.status, 200);
    assert.deepEqual(await hiddenAddresses.json(), []);

    const deliveryUser = await models.User.create({
      name: 'Delivery Home API User',
      phone: '9876543217',
      passwordHash: 'unused-password-hash',
      role: 'delivery',
      status: 'active',
    });
    const roleDenied = await get('/addresses', accessToken(deliveryUser));
    assert.equal(roleDenied.status, 403);
  });

  test('allows a customer to select only their own saved address as default', async () => {
    const customer = await models.User.create({
      name: 'Address Owner',
      phone: '9876543218',
      passwordHash: 'unused-password-hash',
      role: 'customer',
      status: 'active',
    });
    const otherCustomer = await models.User.create({
      name: 'Address Non-owner',
      phone: '9876543219',
      passwordHash: 'unused-password-hash',
      role: 'customer',
      status: 'active',
    });
    const baseAddress = {
      label: 'Home',
      line1: '10 Main Street',
      city: 'Bengaluru',
      pincode: '560001',
      location: { type: 'Point', coordinates: [77.6, 12.9] },
      phone: customer.phone,
    };
    const first = await homeModels.Address.create({
      ...baseAddress,
      customerId: customer._id,
      isDefault: true,
    });
    const second = await homeModels.Address.create({
      ...baseAddress,
      customerId: customer._id,
      line1: '20 Main Street',
    });

    const selected = await fetch(`${baseUrl}/api/v1/addresses/${second._id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken(customer)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ isDefault: true }),
    });
    assert.equal(selected.status, 200);
    assert.equal((await selected.json()).isDefault, true);
    assert.equal((await homeModels.Address.findById(first._id).lean()).isDefault, false);

    const forbiddenSelection = await fetch(`${baseUrl}/api/v1/addresses/${first._id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken(otherCustomer)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ isDefault: true }),
    });
    assert.equal(forbiddenSelection.status, 404);
  });

  test('persists customer wishlists with ownership and unavailable-product snapshots', async () => {
    const customer = await models.User.create({
      name: 'Wishlist Customer',
      phone: '9876543220',
      passwordHash: 'unused-password-hash',
      role: 'customer',
      status: 'active',
    });
    const otherCustomer = await models.User.create({
      name: 'Other Wishlist Customer',
      phone: '9876543221',
      passwordHash: 'unused-password-hash',
      role: 'customer',
      status: 'active',
    });
    const vendor = await homeModels.Vendor.create({
      storeName: 'Wishlist Test Store',
      slug: `wishlist-test-${new mongoose.Types.ObjectId()}`,
      location: { type: 'Point', coordinates: [77.6, 12.9] },
      status: 'approved',
    });
    const category = await homeModels.Category.create({
      name: 'Wishlist Test Category',
      slug: `wishlist-test-${new mongoose.Types.ObjectId()}`,
      aisleKey: 'fruits',
    });
    const product = await homeModels.Product.create({
      vendorId: vendor._id,
      categoryId: category._id,
      name: 'Wishlist Snapshot Apple',
      slug: `wishlist-apple-${new mongoose.Types.ObjectId()}`,
      sku: `WISH-${new mongoose.Types.ObjectId()}`,
      images: ['/products/wishlist-apple.jpg'],
      unit: 'kg',
      unitValue: 1,
      mrp: 5000,
      price: 4500,
    });
    await homeModels.Inventory.create({
      vendorId: vendor._id,
      productId: product._id,
      stock: 0,
    });
    const customerToken = accessToken(customer);
    const otherToken = accessToken(otherCustomer);

    assert.equal((await get('/wishlist')).status, 401);
    assert.equal((await get('/wishlist', customerToken)).status, 200);
    assert.deepEqual(await (await get('/wishlist', customerToken)).json(), []);

    const add = async (token, method = 'POST') =>
      fetch(`${baseUrl}/api/v1/wishlist/${product._id}`, {
        method,
        headers: { Authorization: `Bearer ${token}` },
      });
    const added = await add(customerToken);
    assert.equal(added.status, 200);
    assert.deepEqual(await added.json(), {
      productId: product._id.toString(),
      saved: true,
    });
    assert.equal((await add(customerToken)).status, 200);

    const wishlist = await (await get('/wishlist', customerToken)).json();
    assert.equal(wishlist.length, 1);
    assert.equal(wishlist[0].productId, product._id.toString());
    assert.equal(wishlist[0].available, true);
    assert.equal(wishlist[0].product.inStock, false);
    assert.equal(wishlist[0].store.storeName, vendor.storeName);
    assert.deepEqual(await (await get('/wishlist', otherToken)).json(), []);

    const wrongOwnerDelete = await add(otherToken, 'DELETE');
    assert.equal(wrongOwnerDelete.status, 200);
    assert.equal((await wrongOwnerDelete.json()).saved, false);
    assert.equal((await (await get('/wishlist', customerToken)).json()).length, 1);

    await homeModels.Product.updateOne(
      { _id: product._id },
      { $set: { isActive: false } },
    );
    const inactiveRows = await (await get('/wishlist', customerToken)).json();
    assert.equal(inactiveRows[0].available, false);
    assert.equal(inactiveRows[0].unavailableReason, 'inactive');

    await homeModels.Product.updateOne(
      { _id: product._id },
      { $set: { isActive: true } },
    );
    await homeModels.Vendor.updateOne(
      { _id: vendor._id },
      { $set: { status: 'suspended' } },
    );
    const unavailableStoreRows = await (
      await get('/wishlist', customerToken)
    ).json();
    assert.equal(unavailableStoreRows[0].available, false);
    assert.equal(unavailableStoreRows[0].unavailableReason, 'store_unavailable');
    await homeModels.Vendor.updateOne(
      { _id: vendor._id },
      { $set: { status: 'approved' } },
    );
    await homeModels.Product.deleteOne({ _id: product._id });
    const deletedRows = await (await get('/wishlist', customerToken)).json();
    assert.equal(deletedRows[0].available, false);
    assert.equal(deletedRows[0].unavailableReason, 'deleted');
    assert.equal(deletedRows[0].name, 'Wishlist Snapshot Apple');
    assert.equal(deletedRows[0].image, '/products/wishlist-apple.jpg');

    const removed = await add(customerToken, 'DELETE');
    assert.equal(removed.status, 200);
    assert.deepEqual(await (await get('/wishlist', customerToken)).json(), []);
  });

  test('accepts delivered-order store ratings and serves paginated private shop reviews', async () => {
    const firstCustomer = await models.User.create({
      name: 'Priya Sharma',
      phone: '9876543222',
      passwordHash: 'unused-password-hash',
      role: 'customer',
      status: 'active',
    });
    const secondCustomer = await models.User.create({
      name: 'Ravi',
      phone: '9876543223',
      passwordHash: 'unused-password-hash',
      role: 'customer',
      status: 'active',
    });
    const vendor = await homeModels.Vendor.create({
      storeName: 'Reviewed Test Store',
      slug: `reviewed-store-${new mongoose.Types.ObjectId()}`,
      location: { type: 'Point', coordinates: [77.6, 12.9] },
      status: 'approved',
    });
    const makeOrder = (customer) =>
      homeModels.Order.create({
        orderNo: `REVIEW-${new mongoose.Types.ObjectId()}`,
        customerId: customer._id,
        vendorId: vendor._id,
        items: [],
        pricing: { grandTotal: 0 },
        status: 'delivered',
        deliveredAt: new Date(),
      });
    const firstOrder = await makeOrder(firstCustomer);
    const secondOrder = await makeOrder(secondCustomer);
    const rate = (order, customer, payload) =>
      fetch(`${baseUrl}/api/v1/orders/${order._id}/rating`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken(customer)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/orders/${firstOrder._id}/rating`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ storeRating: 4 }),
        })
      ).status,
      401,
    );
    assert.equal(
      (await rate(firstOrder, secondCustomer, { storeRating: 4 })).status,
      404,
    );
    assert.equal(
      (await rate(firstOrder, firstCustomer, { storeRating: 6 })).status,
      400,
    );
    assert.equal(
      (
        await rate(firstOrder, firstCustomer, {
          storeRating: 4,
          comment: '  Great service.  ',
        })
      ).status,
      200,
    );
    assert.equal(
      (await rate(firstOrder, firstCustomer, { storeRating: 5 })).status,
      409,
    );
    assert.equal(
      (
        await rate(secondOrder, secondCustomer, {
          storeRating: 2,
          riderRating: 3,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await rate(secondOrder, secondCustomer, {
          storeRating: 2,
          comment: '  Good  ',
        })
      ).status,
      200,
    );

    const reviewsResponse = await get(`/stores/${vendor._id}/reviews?limit=1`);
    assert.equal(reviewsResponse.status, 200);
    const page = await reviewsResponse.json();
    assert.equal(page.data.length, 1);
    assert.equal(page.meta.total, 2);
    assert.equal(page.meta.pages, 2);
    assert.deepEqual(page.summary, { average: 3, count: 2 });
    assert.equal(page.data[0].verifiedPurchase, true);
    assert.equal('customerId' in page.data[0], false);
    const secondPage = await (
      await get(`/stores/${vendor._id}/reviews?page=2&limit=1`)
    ).json();
    assert.deepEqual(
      [page.data[0].authorName, secondPage.data[0].authorName].sort(),
      ['Priya S.', 'Ravi'],
    );
    assert.equal(
      (await homeModels.Vendor.findById(vendor._id).lean()).rating,
      3,
    );
    await models.User.updateOne(
      { _id: secondCustomer._id },
      { $set: { status: 'suspended', name: 'Deleted user' } },
    );
    const reviewsAfterAccountClosure = await (
      await get(`/stores/${vendor._id}/reviews?limit=10`)
    ).json();
    assert.ok(
      reviewsAfterAccountClosure.data.some(
        review => review.authorName === 'A customer',
      ),
    );
  });

  const login = await post('/login', {
    identifier: user.phone,
    password: 'CustomerProfilePassword!46',
  });
  const session = await login.json();
  const authHeaders = { Authorization: `Bearer ${session.accessToken}` };

  const missingPassword = await fetch(`${baseUrl}/api/v1/auth/me`, {
    method: 'PATCH',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'new-profile@example.com' }),
  });
  assert.equal(missingPassword.status, 400);

  const updated = await fetch(`${baseUrl}/api/v1/auth/me`, {
    method: 'PATCH',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Updated Customer',
      email: 'new-profile@example.com',
      currentPassword: 'CustomerProfilePassword!46',
    }),
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).email, 'new-profile@example.com');

  const clearedEmail = await fetch(`${baseUrl}/api/v1/auth/me`, {
    method: 'PATCH',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: null,
      currentPassword: 'CustomerProfilePassword!46',
    }),
  });
  assert.equal(clearedEmail.status, 200);
  assert.equal('email' in (await clearedEmail.json()), false);

  const deleted = await fetch(`${baseUrl}/api/v1/auth/me`, {
    method: 'DELETE',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'CustomerProfilePassword!46' }),
  });
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { deleted: true });

  const stored = await models.User.findById(user._id).lean();
  assert.equal(stored.status, 'suspended');
  assert.equal(stored.phone, `deleted-${user._id.toString()}`);
  assert.equal(stored.email, undefined);
});
