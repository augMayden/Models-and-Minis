import { test, expect } from '@playwright/test';

const USERS = {
  buyer: {
    email: 'buyer@marketplace.test',
    password: 'buyer1234',
  },
  seller: {
    email: 'seller@marketplace.test',
    password: 'seller1234',
  },
  admin: {
    email: 'admin@marketplace.test',
    password: 'admin1234',
  },
};

async function login(page, { email, password }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/');
}

async function createListing(page, title, description = 'This is a test listing.', price = '100') {
  await page.goto('/listings/new');
  await page.getByLabel('Listing Title').fill(title);
  await page.getByLabel('Description').fill(description);
  await page.getByLabel('Price').fill(price);
  await page.getByRole('button', { name: /Publish Listing/ }).click();

  await expect(page).toHaveURL(/\/listings\/[^/]+$/);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

test('Should load the homepage', { tag: ['@smoke', '@regression'] }, async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toBeVisible();
});

test.describe('Authentication & Registration', () => {
  test('Should load the register page', { tag: '@regression' }, async ({ page }) => {
    await page.goto('/register');
    await expect(page).toHaveURL('/register');
    await expect(page.getByRole('heading', { name: 'Register' })).toBeVisible();
  });

  test('Should be able to register a new user', { tag: ['@smoke', '@regression'] }, async ({ page }) => {
    const suffix = Date.now();
    const username = `newuser_${suffix}`;
    const email = `newuser_${suffix}@marketplace.test`;

    await page.goto('/register');
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password:', { exact: true }).fill('newuser1234');
    await page.getByLabel('Confirm Password:', { exact: true }).fill('newuser1234');
    await page.getByRole('checkbox', { name: 'Buyer' }).check();
    await page.getByRole('button', { name: 'Register' }).click();

    await expect(page).toHaveURL('/');
  });

  test('Should load the login page', { tag: '@regression' }, async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveURL('/login');
    await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  });

  test('Should log in successfully', { tag: ['@smoke', '@regression'] }, async ({ page }) => {
    await login(page, USERS.buyer);
  });
});

test.describe('Buyer Flow', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.buyer);
  });

  test('Should load the listings page', { tag: ['@smoke', '@regression'] }, async ({ page }) => {
    await page.goto('/listings');
    await expect(page).toHaveURL('/listings');
    await expect(page.getByRole('heading', { name: 'Listings', level: 1 })).toBeVisible();
  });

  test('Should be able to add an existing listing to cart', { tag: ['@smoke', '@regression'] }, async ({ page }) => {
    await page.goto('/listings');

    const firstListing = page.locator('a[href*="/listings/"]').first();
    await expect(firstListing).toBeVisible();
    await firstListing.click();

    await expect(page).toHaveURL(/\/listings\/[^/]+$/);
    await page.getByRole('button', { name: 'Add to Cart' }).click();
    await expect(page.getByText('Added to cart')).toBeVisible();
  });

  test('Should be able to access cart page', { tag: '@regression' }, async ({ page }) => {
    await page.goto('/buyer/cart');
    await expect(page).toHaveURL('/buyer/cart');
    await expect(page.getByRole('heading', { name: 'Your Cart', level: 1 })).toBeVisible();
  });

  test('Should be able to checkout cart', { tag: '@regression' }, async ({ page }) => {
    await page.goto('/buyer/cart');
    await expect(page).toHaveURL('/buyer/cart');

    await page.getByRole('button', { name: 'Checkout' }).click();
    await expect(page).toHaveURL('/checkout');
  });
});

test.describe('Seller Flow', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.seller);
  });

  test('Should be able to access listing creation page', { tag: '@regression' }, async ({ page }) => {
    await page.goto('/listings/new');
    await expect(page).toHaveURL('/listings/new');
    await expect(
      page.getByRole('heading', { name: 'Create a New Listing', level: 1 })
    ).toBeVisible();
  });

  test('Should be able to create a new listing', { tag: ['@smoke', '@regression'] }, async ({ page }) => {
    const title = `Regression Listing ${Date.now()}`;
    await createListing(page, title);
  });
});

test.describe('Admin Flow', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.admin);
  });

  test('Should be able to remove a listing', { tag: '@regression' }, async ({ page }) => {
    const title = `Removable Listing ${Date.now()}`;

    // Create a dedicated listing so this test does not depend on prior test order
    await page.goto('/login');
    await page.getByRole('link', { name: /log out/i }).click().catch(() => {});
    await login(page, USERS.seller);
    await createListing(page, title);

    // Switch back to admin and remove it
    await login(page, USERS.admin);
    await page.goto('/listings');

    const targetListing = page.locator('a[href*="/listings/"]').filter({ hasText: title }).first();
    await expect(targetListing).toBeVisible();
    await targetListing.click();

    await expect(page).toHaveURL(/\/listings\/[^/]+$/);
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('Listing removed')).toBeVisible();
  });

  test('Should be able to view users', { tag: '@regression' }, async ({ page }) => {
    // Adjust '/admin/users' and heading text if your SvelteKit route or heading differs
    await page.goto('/admin/users');
    await expect(page).toHaveURL('/admin/users');
    await expect(page.getByRole('heading', { name: /users/i })).toBeVisible();
    await expect(page.getByText(USERS.buyer.email)).toBeVisible();
  });
});